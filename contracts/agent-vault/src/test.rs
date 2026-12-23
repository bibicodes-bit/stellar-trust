extern crate std;
use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    auth::{Context, ContractContext},
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, IntoVal, Symbol, Val,
};

const NOW: u64 = 1_800_000_000;

struct T {
    env: Env,
    key: SigningKey,
    owner: Address,
    asset: Address,
    service: Address,
    vault: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let key = SigningKey::from_bytes(&[7; 32]);
    let owner = Address::generate(&env);
    let service = Address::generate(&env);
    let asset = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    StellarAssetClient::new(&env, &asset).mint(&owner, &1_000);
    let vault = env.register(
        AgentVault,
        AgentVaultArgs::__constructor(
            &owner,
            &BytesN::from_array(&env, key.verifying_key().as_bytes()),
            &asset,
            &50,
            &100,
            &(NOW + 1000),
            &vec![&env, service.clone()],
            &200,
        ),
    );
    T {
        env,
        key,
        owner,
        asset,
        service,
        vault,
    }
}

fn call(t: &T, asset: &Address, f: &str, to: &Address, amount: i128) -> Context {
    let args: Vec<Val> = vec![
        &t.env,
        t.vault.into_val(&t.env),
        to.into_val(&t.env),
        amount.into_val(&t.env),
    ];
    Context::Contract(ContractContext {
        contract: asset.clone(),
        fn_name: Symbol::new(&t.env, f),
        args,
    })
}

fn check_with(t: &T, key: &SigningKey, ctx: Vec<Context>) -> Result<(), Option<Error>> {
    let payload = [9u8; 32];
    let sig = BytesN::from_array(&t.env, &key.sign(&payload).to_bytes());
    t.env
        .try_invoke_contract_check_auth::<Error>(
            &t.vault,
            &BytesN::from_array(&t.env, &payload),
            sig.into_val(&t.env),
            &ctx,
        )
        .map_err(|e| e.ok())
}

fn pay(t: &T, to: &Address, amount: i128) -> Result<(), Option<Error>> {
    check_with(
        t,
        &t.key,
        vec![&t.env, call(t, &t.asset, "transfer", to, amount)],
    )
}

#[test]
fn constructor_funds_vault_from_owner() {
    let t = setup();
    let token = TokenClient::new(&t.env, &t.asset);
    assert_eq!(token.balance(&t.vault), 200);
    assert_eq!(token.balance(&t.owner), 800);
}

#[test]
fn allows_payment_within_policy_and_tracks_spend() {
    let t = setup();
    assert_eq!(pay(&t, &t.service, 50), Ok(()));
    assert_eq!(AgentVaultClient::new(&t.env, &t.vault).get().spent, 50);
}

#[test]
fn rejects_over_payment_limit() {
    let t = setup();
    assert_eq!(pay(&t, &t.service, 51), Err(Some(Error::OverPaymentLimit)));
}

#[test]
fn rejects_over_total_budget_even_though_vault_holds_more() {
    let t = setup();
    pay(&t, &t.service, 50).unwrap();
    pay(&t, &t.service, 50).unwrap();
    assert_eq!(pay(&t, &t.service, 1), Err(Some(Error::OverBudget)));
    assert_eq!(AgentVaultClient::new(&t.env, &t.vault).get().spent, 100);
}

#[test]
fn rejects_unapproved_recipient_asset_and_function() {
    let t = setup();
    let other = Address::generate(&t.env);
    assert_eq!(pay(&t, &other, 1), Err(Some(Error::RecipientNotApproved)));
    let ctx = vec![&t.env, call(&t, &other, "transfer", &t.service, 1)];
    assert_eq!(check_with(&t, &t.key, ctx), Err(Some(Error::AssetNotApproved)));
    let ctx = vec![&t.env, call(&t, &t.asset, "approve", &t.service, 1)];
    assert_eq!(check_with(&t, &t.key, ctx), Err(Some(Error::NotASinglePayment)));
}

#[test]
fn rejects_zero_negative_and_batched_payments() {
    let t = setup();
    assert_eq!(pay(&t, &t.service, 0), Err(Some(Error::InvalidAmount)));
    assert_eq!(pay(&t, &t.service, -5), Err(Some(Error::InvalidAmount)));
    let c = call(&t, &t.asset, "transfer", &t.service, 1);
    let ctx = vec![&t.env, c.clone(), c];
    assert_eq!(check_with(&t, &t.key, ctx), Err(Some(Error::NotASinglePayment)));
}

#[test]
fn rejects_expired_and_frozen() {
    let t = setup();
    let c = AgentVaultClient::new(&t.env, &t.vault);
    c.set_frozen(&true);
    assert_eq!(pay(&t, &t.service, 1), Err(Some(Error::Frozen)));
    c.set_frozen(&false);
    assert_eq!(pay(&t, &t.service, 1), Ok(()));
    t.env.ledger().set_timestamp(NOW + 1000);
    assert_eq!(pay(&t, &t.service, 1), Err(Some(Error::Expired)));
}

#[test]
fn rejects_wrong_agent_key() {
    let t = setup();
    let ctx = vec![&t.env, call(&t, &t.asset, "transfer", &t.service, 1)];
    assert!(check_with(&t, &SigningKey::from_bytes(&[8; 32]), ctx).is_err());
    assert_eq!(AgentVaultClient::new(&t.env, &t.vault).get().spent, 0);
}

#[test]
fn agent_cannot_change_its_own_policy() {
    let t = setup();
    // The vault's own authorization never covers calls to the vault itself.
    for f in ["set_policy", "withdraw", "set_frozen"] {
        let ctx = vec![&t.env, call(&t, &t.vault, f, &t.service, 1)];
        assert_eq!(check_with(&t, &t.key, ctx), Err(Some(Error::AssetNotApproved)));
    }
    // And those functions require the owner's signature.
    t.env.set_auths(&[]);
    let c = AgentVaultClient::new(&t.env, &t.vault);
    assert!(c.try_set_frozen(&true).is_err());
    assert!(c.try_withdraw(&1).is_err());
    assert!(c
        .try_set_policy(&90, &1000, &(NOW + 9999), &vec![&t.env, t.service.clone()])
        .is_err());
}

#[test]
fn owner_can_update_policy_but_not_below_spent() {
    let t = setup();
    let c = AgentVaultClient::new(&t.env, &t.vault);
    let to = vec![&t.env, t.service.clone()];
    pay(&t, &t.service, 50).unwrap();
    assert_eq!(
        c.try_set_policy(&10, &40, &(NOW + 9999), &to),
        Err(Ok(Error::InvalidPolicy))
    );
    c.set_policy(&60, &200, &(NOW + 9999), &to);
    assert_eq!(pay(&t, &t.service, 60), Ok(()));
    assert_eq!(c.get().spent, 110);
}

#[test]
fn withdraw_returns_funds_to_owner() {
    let t = setup();
    let c = AgentVaultClient::new(&t.env, &t.vault);
    c.withdraw(&200);
    assert_eq!(TokenClient::new(&t.env, &t.asset).balance(&t.owner), 1_000);
    assert_eq!(c.try_withdraw(&0), Err(Ok(Error::InvalidAmount)));
}
