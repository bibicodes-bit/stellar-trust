#![no_std]
//! Agent Vault: a Stellar contract account that holds an AI agent's budget.
//!
//! The agent's key can authorize exactly one kind of action: a single
//! `transfer` of the configured asset, to an approved recipient, within the
//! per-payment limit, the total budget and the expiry. The network checks this
//! in `__check_auth` on every payment, so the limits hold even if the agent,
//! its prompt or the Stellar Trust server is compromised.
//!
//! `__check_auth` deliberately emits no events: x402 facilitators reject a
//! payment whose simulation contains any event other than the token transfer.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    symbol_short, token, Address, BytesN, Env, TryFromVal, Vec,
};

const DAY: u32 = 17_280;
const MAX_RECIPIENTS: u32 = 10;
const STATE: soroban_sdk::Symbol = symbol_short!("STATE");

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Vault {
    pub owner: Address,
    pub agent: BytesN<32>,
    pub asset: Address,
    pub max_per_payment: i128,
    pub budget: i128,
    pub spent: i128,
    pub expires_at: u64,
    pub frozen: bool,
    pub recipients: Vec<Address>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidPolicy = 1,
    Frozen = 2,
    Expired = 3,
    NotASinglePayment = 4,
    AssetNotApproved = 5,
    RecipientNotApproved = 6,
    InvalidAmount = 7,
    OverPaymentLimit = 8,
    OverBudget = 9,
}

#[contractevent]
pub struct PolicyChanged {
    #[topic]
    pub owner: Address,
    pub max_per_payment: i128,
    pub budget: i128,
    pub expires_at: u64,
}

#[contractevent]
pub struct FreezeChanged {
    #[topic]
    pub owner: Address,
    pub frozen: bool,
}

#[contractevent]
pub struct Withdrawn {
    #[topic]
    pub owner: Address,
    pub amount: i128,
}

#[contract]
pub struct AgentVault;

fn load(env: &Env) -> Vault {
    env.storage().instance().get(&STATE).unwrap()
}

fn save(env: &Env, v: &Vault) {
    env.storage().instance().set(&STATE, v);
}

fn check_policy(env: &Env, v: &Vault) -> Result<(), Error> {
    let ok = v.max_per_payment > 0
        && v.budget >= v.max_per_payment
        && v.budget >= v.spent
        && v.expires_at > env.ledger().timestamp()
        && !v.recipients.is_empty()
        && v.recipients.len() <= MAX_RECIPIENTS;
    if ok {
        Ok(())
    } else {
        Err(Error::InvalidPolicy)
    }
}

#[contractimpl]
impl AgentVault {
    /// Deploys the vault and moves `deposit` in from the owner, so one owner
    /// signature creates, configures and funds the agent.
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        owner: Address,
        agent: BytesN<32>,
        asset: Address,
        max_per_payment: i128,
        budget: i128,
        expires_at: u64,
        recipients: Vec<Address>,
        deposit: i128,
    ) -> Result<(), Error> {
        owner.require_auth();
        let v = Vault {
            owner: owner.clone(),
            agent,
            asset: asset.clone(),
            max_per_payment,
            budget,
            spent: 0,
            expires_at,
            frozen: false,
            recipients,
        };
        check_policy(&env, &v)?;
        if deposit < 0 {
            return Err(Error::InvalidAmount);
        }
        save(&env, &v);
        env.storage().instance().extend_ttl(30 * DAY, 60 * DAY);
        if deposit > 0 {
            token::Client::new(&env, &asset).transfer(
                &owner,
                env.current_contract_address(),
                &deposit,
            );
        }
        Ok(())
    }

    /// Replaces the limits. Owner only; the amount already spent is kept.
    pub fn set_policy(
        env: Env,
        max_per_payment: i128,
        budget: i128,
        expires_at: u64,
        recipients: Vec<Address>,
    ) -> Result<(), Error> {
        let mut v = load(&env);
        v.owner.require_auth();
        v.max_per_payment = max_per_payment;
        v.budget = budget;
        v.expires_at = expires_at;
        v.recipients = recipients;
        check_policy(&env, &v)?;
        save(&env, &v);
        env.storage().instance().extend_ttl(30 * DAY, 60 * DAY);
        PolicyChanged {
            owner: v.owner,
            max_per_payment,
            budget,
            expires_at,
        }
        .publish(&env);
        Ok(())
    }

    /// Stops or resumes all agent payments. Owner only.
    pub fn set_frozen(env: Env, frozen: bool) {
        let mut v = load(&env);
        v.owner.require_auth();
        v.frozen = frozen;
        save(&env, &v);
        FreezeChanged {
            owner: v.owner,
            frozen,
        }
        .publish(&env);
    }

    /// Returns unspent funds to the owner. Owner only, and only to the owner.
    pub fn withdraw(env: Env, amount: i128) -> Result<(), Error> {
        let v = load(&env);
        v.owner.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        token::Client::new(&env, &v.asset).transfer(
            &env.current_contract_address(),
            &v.owner,
            &amount,
        );
        Withdrawn {
            owner: v.owner,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get(env: Env) -> Vault {
        load(&env)
    }
}

#[contractimpl]
impl CustomAccountInterface for AgentVault {
    type Signature = BytesN<64>;
    type Error = Error;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: BytesN<64>,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let mut v = load(&env);
        env.crypto()
            .ed25519_verify(&v.agent, &signature_payload.into(), &signature);

        if v.frozen {
            return Err(Error::Frozen);
        }
        if env.ledger().timestamp() >= v.expires_at {
            return Err(Error::Expired);
        }
        if auth_contexts.len() != 1 {
            return Err(Error::NotASinglePayment);
        }
        let Some(Context::Contract(call)) = auth_contexts.get(0) else {
            return Err(Error::NotASinglePayment);
        };
        if call.contract != v.asset {
            return Err(Error::AssetNotApproved);
        }
        if call.fn_name != symbol_short!("transfer") || call.args.len() != 3 {
            return Err(Error::NotASinglePayment);
        }
        // args = (from, to, amount). `from` is this vault, or the token would
        // not be asking for this vault's authorization.
        let to = Address::try_from_val(&env, &call.args.get_unchecked(1))
            .map_err(|_| Error::RecipientNotApproved)?;
        if !v.recipients.contains(&to) {
            return Err(Error::RecipientNotApproved);
        }
        let amount = i128::try_from_val(&env, &call.args.get_unchecked(2))
            .map_err(|_| Error::InvalidAmount)?;
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if amount > v.max_per_payment {
            return Err(Error::OverPaymentLimit);
        }
        let spent = v.spent.checked_add(amount).ok_or(Error::OverBudget)?;
        if spent > v.budget {
            return Err(Error::OverBudget);
        }
        v.spent = spent;
        save(&env, &v);
        Ok(())
    }
}

#[cfg(test)]
mod test;
