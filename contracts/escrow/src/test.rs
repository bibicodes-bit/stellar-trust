extern crate std;
use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, Env, IntoVal,
};

const NOW: u64 = 1_800_000_000;
const DEADLINE: u64 = NOW + 1_000;

struct T {
    env: Env,
    c: EscrowClient<'static>,
    token: TokenClient<'static>,
    buyer: Address,
    seller: Address,
    arbiter: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let (buyer, seller, arbiter) = (
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    );
    let asset = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    StellarAssetClient::new(&env, &asset).mint(&buyer, &10_000);
    let c = EscrowClient::new(&env, &env.register(Escrow, ()));
    let token = TokenClient::new(&env, &asset);
    T {
        env,
        c,
        token,
        buyer,
        seller,
        arbiter,
    }
}

fn hash(t: &T, n: u8) -> BytesN<32> {
    BytesN::from_array(&t.env, &[n; 32])
}

fn inputs(t: &T, amounts: &[i128], deadline: u64) -> Vec<MilestoneInput> {
    let mut v = Vec::new(&t.env);
    for a in amounts {
        v.push_back(MilestoneInput {
            amount: *a,
            deadline,
        });
    }
    v
}

fn create(t: &T) -> u64 {
    t.c.create(
        &t.buyer,
        &t.seller,
        &t.arbiter,
        &t.token.address,
        &hash(t, 1),
        &inputs(t, &[500, 700, 800], DEADLINE),
    )
}

fn funded(t: &T) -> u64 {
    let id = create(t);
    t.c.fund(&id);
    id
}

fn try_create(
    t: &T,
    seller: &Address,
    arbiter: &Address,
    ms: Vec<MilestoneInput>,
) -> Result<u64, Error> {
    match t
        .c
        .try_create(&t.buyer, seller, arbiter, &t.token.address, &hash(t, 1), &ms)
    {
        Ok(v) => Ok(v.unwrap()),
        Err(e) => Err(e.unwrap()),
    }
}

#[test]
fn full_journey_pays_seller_and_closes() {
    let t = setup();
    let id = funded(&t);
    assert_eq!(t.token.balance(&t.c.address), 2_000);
    for (i, paid) in [(0u32, 500), (1, 1_200), (2, 2_000)] {
        t.c.submit(&id, &i, &hash(&t, 5));
        t.c.approve(&id, &i, &hash(&t, 5));
        assert_eq!(t.token.balance(&t.seller), paid);
    }
    assert_eq!(t.c.get(&id).status, AgreementStatus::Closed);
    assert_eq!(t.token.balance(&t.c.address), 0);
}

#[test]
fn create_validates_input() {
    let t = setup();
    let ok = || inputs(&t, &[1], DEADLINE);
    let e = |s: &Address, a: &Address, m| try_create(&t, s, a, m).unwrap_err();
    assert_eq!(e(&t.buyer, &t.arbiter, ok()), Error::InvalidParties);
    assert_eq!(e(&t.seller, &t.seller, ok()), Error::InvalidParties);
    assert_eq!(e(&t.seller, &t.buyer, ok()), Error::InvalidParties);
    assert_eq!(e(&t.c.address, &t.arbiter, ok()), Error::InvalidParties);
    let ms = |a: &[i128], d| inputs(&t, a, d);
    let (s, a) = (&t.seller, &t.arbiter);
    assert_eq!(e(s, a, ms(&[], DEADLINE)), Error::InvalidMilestones);
    assert_eq!(e(s, a, ms(&[1; 11], DEADLINE)), Error::InvalidMilestones);
    assert_eq!(e(s, a, ms(&[5, 0], DEADLINE)), Error::InvalidAmount);
    assert_eq!(e(s, a, ms(&[-5], DEADLINE)), Error::InvalidAmount);
    assert_eq!(e(s, a, ms(&[i128::MAX, 1], DEADLINE)), Error::InvalidAmount);
    assert_eq!(e(s, a, ms(&[5], NOW)), Error::InvalidDeadline);
}

#[test]
fn only_buyer_can_fund_and_only_once() {
    let t = setup();
    let id = create(&t);
    t.env.mock_auths(&[MockAuth {
        address: &t.seller,
        invoke: &MockAuthInvoke {
            contract: &t.c.address,
            fn_name: "fund",
            args: (id,).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.c.try_fund(&id).is_err());
    assert_eq!(t.token.balance(&t.c.address), 0);
    t.env.mock_all_auths();
    t.c.fund(&id);
    assert_eq!(t.c.try_fund(&id), Err(Ok(Error::WrongAgreementState)));
    assert_eq!(t.token.balance(&t.c.address), 2_000);
}

#[test]
fn seller_cannot_approve_own_evidence() {
    let t = setup();
    let id = funded(&t);
    t.c.submit(&id, &0, &hash(&t, 5));
    t.env.mock_auths(&[MockAuth {
        address: &t.seller,
        invoke: &MockAuthInvoke {
            contract: &t.c.address,
            fn_name: "approve",
            args: (id, 0u32, hash(&t, 5)).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.c.try_approve(&id, &0, &hash(&t, 5)).is_err());
    assert_eq!(t.token.balance(&t.seller), 0);
}

#[test]
fn approve_requires_submitted_and_matching_evidence() {
    let t = setup();
    let id = funded(&t);
    let h = hash(&t, 5);
    assert_eq!(t.c.try_approve(&id, &0, &h), Err(Ok(Error::WrongMilestoneState)));
    t.c.submit(&id, &0, &h);
    // Seller swaps the evidence after the buyer reviewed it.
    t.c.submit(&id, &0, &hash(&t, 6));
    assert_eq!(t.c.try_approve(&id, &0, &h), Err(Ok(Error::EvidenceMismatch)));
    t.c.approve(&id, &0, &hash(&t, 6));
}

#[test]
fn milestone_cannot_be_released_twice() {
    let t = setup();
    let id = funded(&t);
    let h = hash(&t, 5);
    t.c.submit(&id, &0, &h);
    t.c.approve(&id, &0, &h);
    assert_eq!(t.c.try_approve(&id, &0, &h), Err(Ok(Error::WrongMilestoneState)));
    assert_eq!(t.c.try_submit(&id, &0, &h), Err(Ok(Error::WrongMilestoneState)));
    assert_eq!(
        t.c.try_refund(&id, &0, &t.seller),
        Err(Ok(Error::WrongMilestoneState))
    );
    assert_eq!(t.token.balance(&t.seller), 500);
}

#[test]
fn unfunded_agreement_cannot_progress_and_can_be_cancelled() {
    let t = setup();
    let id = create(&t);
    let e = Err(Ok(Error::WrongAgreementState));
    assert_eq!(t.c.try_submit(&id, &0, &hash(&t, 5)), e);
    assert_eq!(t.c.try_dispute(&id, &0, &t.buyer), e);
    t.c.cancel(&id);
    assert_eq!(t.c.try_fund(&id), e);
    let id = funded(&t);
    assert_eq!(t.c.try_cancel(&id), e);
}

#[test]
fn buyer_refund_only_after_deadline_with_nothing_submitted() {
    let t = setup();
    let id = funded(&t);
    t.c.submit(&id, &1, &hash(&t, 5));
    assert_eq!(t.c.try_refund(&id, &0, &t.buyer), Err(Ok(Error::NotExpired)));
    t.env.ledger().set_timestamp(DEADLINE + 1);
    t.c.refund(&id, &0, &t.buyer);
    assert_eq!(t.token.balance(&t.buyer), 8_500);
    assert_eq!(
        t.c.try_refund(&id, &1, &t.buyer),
        Err(Ok(Error::WrongMilestoneState))
    );
    // A late first submission cannot block the refund.
    assert_eq!(
        t.c.try_submit(&id, &2, &hash(&t, 5)),
        Err(Ok(Error::Expired))
    );
    assert_eq!(
        t.c.try_dispute(&id, &2, &t.seller),
        Err(Ok(Error::Expired))
    );
}

#[test]
fn seller_can_refund_early_and_strangers_cannot() {
    let t = setup();
    let id = funded(&t);
    let stranger = Address::generate(&t.env);
    let e = Err(Ok(Error::NotAParty));
    assert_eq!(t.c.try_refund(&id, &0, &stranger), e);
    assert_eq!(t.c.try_dispute(&id, &0, &stranger), e);
    t.c.refund(&id, &0, &t.seller);
    assert_eq!(t.token.balance(&t.buyer), 8_500);
}

#[test]
fn dispute_blocks_release_and_refund_until_arbiter_rules() {
    let t = setup();
    let id = funded(&t);
    let h = hash(&t, 5);
    assert_eq!(t.c.try_resolve(&id, &1, &1), Err(Ok(Error::WrongMilestoneState)));
    t.c.submit(&id, &1, &h);
    t.c.dispute(&id, &1, &t.buyer);
    let e = Err(Ok(Error::WrongMilestoneState));
    assert_eq!(t.c.try_approve(&id, &1, &h), e);
    assert_eq!(t.c.try_submit(&id, &1, &h), e);
    t.env.ledger().set_timestamp(DEADLINE + 1);
    assert_eq!(t.c.try_refund(&id, &1, &t.buyer), e);
    assert_eq!(t.c.try_refund(&id, &1, &t.seller), e);
    assert_eq!(t.c.try_resolve(&id, &1, &701), Err(Ok(Error::InvalidAmount)));
    assert_eq!(t.c.try_resolve(&id, &1, &-1), Err(Ok(Error::InvalidAmount)));
    t.c.resolve(&id, &1, &300);
    assert_eq!(t.token.balance(&t.seller), 300);
    assert_eq!(t.token.balance(&t.buyer), 8_400);
    assert_eq!(t.c.try_resolve(&id, &1, &300), e);
}

#[test]
fn only_arbiter_can_resolve() {
    let t = setup();
    let id = funded(&t);
    t.c.dispute(&id, &0, &t.seller);
    t.env.mock_auths(&[MockAuth {
        address: &t.buyer,
        invoke: &MockAuthInvoke {
            contract: &t.c.address,
            fn_name: "resolve",
            args: (id, 0u32, 0i128).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.c.try_resolve(&id, &0, &0).is_err());
}

#[test]
fn absent_arbiter_cannot_lock_funds_forever() {
    let t = setup();
    let id = funded(&t);
    t.c.dispute(&id, &1, &t.buyer);
    assert_eq!(
        t.c.try_resolve_timeout(&id, &1, &t.seller),
        Err(Ok(Error::NotExpired))
    );
    t.env.ledger().set_timestamp(NOW + ARBITER_TIMEOUT_SECS + 1);
    t.c.resolve_timeout(&id, &1, &t.seller);
    assert_eq!(t.token.balance(&t.seller), 350);
    assert_eq!(t.token.balance(&t.buyer), 8_350);
}

#[test]
fn agreements_cannot_touch_each_others_funds() {
    let t = setup();
    let a = funded(&t);
    let b = funded(&t);
    for i in 0..3 {
        t.c.submit(&a, &i, &hash(&t, 5));
        t.c.approve(&a, &i, &hash(&t, 5));
    }
    assert_eq!(t.token.balance(&t.c.address), 2_000);
    assert_eq!(t.c.get(&b).status, AgreementStatus::Funded);
    assert_eq!(t.c.try_get(&99), Err(Ok(Error::NotFound)));
}
