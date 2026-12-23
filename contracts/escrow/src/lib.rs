#![no_std]
//! Stellar Trust escrow: milestone-based agreements between a buyer and a
//! seller, with a named arbiter for disputes.
//!
//! There is no admin, no upgrade path and no way to move funds other than to
//! the buyer or the seller of the agreement they belong to.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN,
    Env, Vec,
};

const DAY: u32 = 17_280;
const MAX_MILESTONES: u32 = 10;
/// If the arbiter has not ruled this long after a dispute opens, either party
/// can split the milestone evenly, so funds can never be locked forever.
pub const ARBITER_TIMEOUT_SECS: u64 = 30 * 24 * 60 * 60;

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum AgreementStatus {
    Created,
    Funded,
    Closed,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum MilestoneStatus {
    Pending,
    Submitted,
    Released,
    Refunded,
    Disputed,
    Resolved,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct MilestoneInput {
    pub amount: i128,
    /// Unix seconds. After this, an undelivered milestone can be refunded.
    pub deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Milestone {
    pub amount: i128,
    pub deadline: u64,
    pub status: MilestoneStatus,
    /// SHA-256 of the evidence the seller submitted.
    pub evidence: Option<BytesN<32>>,
    pub disputed_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Agreement {
    pub buyer: Address,
    pub seller: Address,
    pub arbiter: Address,
    pub asset: Address,
    pub total: i128,
    /// SHA-256 of the human-readable terms both parties reviewed.
    pub terms: BytesN<32>,
    pub status: AgreementStatus,
    pub milestones: Vec<Milestone>,
}

#[contracttype]
enum Key {
    Next,
    Agreement(u64),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    InvalidParties = 2,
    InvalidMilestones = 3,
    InvalidAmount = 4,
    InvalidDeadline = 5,
    WrongAgreementState = 6,
    WrongMilestoneState = 7,
    EvidenceMismatch = 8,
    NotExpired = 9,
    Expired = 10,
    NotAParty = 11,
}

#[contractevent]
pub struct Created {
    #[topic]
    pub id: u64,
    pub buyer: Address,
    pub seller: Address,
    pub total: i128,
}
#[contractevent]
pub struct Funded {
    #[topic]
    pub id: u64,
    pub total: i128,
}
#[contractevent]
pub struct Cancelled {
    #[topic]
    pub id: u64,
}
#[contractevent]
pub struct EvidenceSubmitted {
    #[topic]
    pub id: u64,
    #[topic]
    pub milestone: u32,
    pub evidence: BytesN<32>,
}
#[contractevent]
pub struct Released {
    #[topic]
    pub id: u64,
    #[topic]
    pub milestone: u32,
    pub amount: i128,
}
#[contractevent]
pub struct Refunded {
    #[topic]
    pub id: u64,
    #[topic]
    pub milestone: u32,
    pub amount: i128,
}
#[contractevent]
pub struct Disputed {
    #[topic]
    pub id: u64,
    #[topic]
    pub milestone: u32,
    pub by: Address,
}
#[contractevent]
pub struct Resolved {
    #[topic]
    pub id: u64,
    #[topic]
    pub milestone: u32,
    pub to_seller: i128,
    pub to_buyer: i128,
}

#[contract]
pub struct Escrow;

fn load(env: &Env, id: u64) -> Result<Agreement, Error> {
    env.storage()
        .persistent()
        .get(&Key::Agreement(id))
        .ok_or(Error::NotFound)
}

fn save(env: &Env, id: u64, a: &Agreement) {
    let key = Key::Agreement(id);
    env.storage().persistent().set(&key, a);
    env.storage().persistent().extend_ttl(&key, 60 * DAY, 120 * DAY);
    env.storage().instance().extend_ttl(60 * DAY, 120 * DAY);
}

fn funded_milestone(a: &Agreement, index: u32) -> Result<Milestone, Error> {
    if a.status != AgreementStatus::Funded {
        return Err(Error::WrongAgreementState);
    }
    a.milestones.get(index).ok_or(Error::NotFound)
}

/// Records the milestone's final state and closes the agreement once every
/// milestone is settled. Always called before tokens move.
fn settle(env: &Env, id: u64, a: &mut Agreement, index: u32, m: Milestone) {
    a.milestones.set(index, m);
    let open = a.milestones.iter().any(|m| {
        matches!(
            m.status,
            MilestoneStatus::Pending | MilestoneStatus::Submitted | MilestoneStatus::Disputed
        )
    });
    if !open {
        a.status = AgreementStatus::Closed;
    }
    save(env, id, a);
}

fn pay(env: &Env, asset: &Address, to: &Address, amount: i128) {
    if amount > 0 {
        token::Client::new(env, asset).transfer(&env.current_contract_address(), to, &amount);
    }
}

fn split(env: &Env, id: u64, a: &mut Agreement, index: u32, mut m: Milestone, to_seller: i128) {
    let to_buyer = m.amount - to_seller;
    m.status = MilestoneStatus::Resolved;
    settle(env, id, a, index, m);
    pay(env, &a.asset, &a.seller, to_seller);
    pay(env, &a.asset, &a.buyer, to_buyer);
    Resolved {
        id,
        milestone: index,
        to_seller,
        to_buyer,
    }
    .publish(env);
}

#[contractimpl]
impl Escrow {
    pub fn create(
        env: Env,
        buyer: Address,
        seller: Address,
        arbiter: Address,
        asset: Address,
        terms: BytesN<32>,
        milestones: Vec<MilestoneInput>,
    ) -> Result<u64, Error> {
        buyer.require_auth();
        let this = env.current_contract_address();
        if buyer == seller
            || arbiter == buyer
            || arbiter == seller
            || buyer == this
            || seller == this
        {
            return Err(Error::InvalidParties);
        }
        if milestones.is_empty() || milestones.len() > MAX_MILESTONES {
            return Err(Error::InvalidMilestones);
        }
        let mut total: i128 = 0;
        let mut stored = Vec::new(&env);
        for m in milestones.iter() {
            if m.amount <= 0 {
                return Err(Error::InvalidAmount);
            }
            if m.deadline <= env.ledger().timestamp() {
                return Err(Error::InvalidDeadline);
            }
            total = total.checked_add(m.amount).ok_or(Error::InvalidAmount)?;
            stored.push_back(Milestone {
                amount: m.amount,
                deadline: m.deadline,
                status: MilestoneStatus::Pending,
                evidence: None,
                disputed_at: 0,
            });
        }
        let id: u64 = env.storage().instance().get(&Key::Next).unwrap_or(1);
        env.storage().instance().set(&Key::Next, &(id + 1));
        save(
            &env,
            id,
            &Agreement {
                buyer: buyer.clone(),
                seller: seller.clone(),
                arbiter,
                asset,
                total,
                terms,
                status: AgreementStatus::Created,
                milestones: stored,
            },
        );
        Created {
            id,
            buyer,
            seller,
            total,
        }
        .publish(&env);
        Ok(id)
    }

    /// Moves the full agreement amount from the buyer into escrow.
    pub fn fund(env: Env, id: u64) -> Result<(), Error> {
        let mut a = load(&env, id)?;
        a.buyer.require_auth();
        if a.status != AgreementStatus::Created {
            return Err(Error::WrongAgreementState);
        }
        a.status = AgreementStatus::Funded;
        save(&env, id, &a);
        let token = token::Client::new(&env, &a.asset);
        let this = env.current_contract_address();
        let before = token.balance(&this);
        token.transfer(&a.buyer, &this, &a.total);
        // Refuse assets that deliver less than the amount sent.
        if token.balance(&this) - before != a.total {
            return Err(Error::InvalidAmount);
        }
        Funded { id, total: a.total }.publish(&env);
        Ok(())
    }

    /// Withdraws an agreement that was never funded.
    pub fn cancel(env: Env, id: u64) -> Result<(), Error> {
        let mut a = load(&env, id)?;
        a.buyer.require_auth();
        if a.status != AgreementStatus::Created {
            return Err(Error::WrongAgreementState);
        }
        a.status = AgreementStatus::Cancelled;
        save(&env, id, &a);
        Cancelled { id }.publish(&env);
        Ok(())
    }

    /// The seller records the hash of their evidence. It can be replaced until
    /// the buyer approves it.
    pub fn submit(env: Env, id: u64, milestone: u32, evidence: BytesN<32>) -> Result<(), Error> {
        let mut a = load(&env, id)?;
        a.seller.require_auth();
        let mut m = funded_milestone(&a, milestone)?;
        match m.status {
            // A first submission must be on time, or a late one could block
            // the buyer's refund.
            MilestoneStatus::Pending if env.ledger().timestamp() > m.deadline => {
                return Err(Error::Expired)
            }
            MilestoneStatus::Pending | MilestoneStatus::Submitted => {}
            _ => return Err(Error::WrongMilestoneState),
        }
        m.status = MilestoneStatus::Submitted;
        m.evidence = Some(evidence.clone());
        a.milestones.set(milestone, m);
        save(&env, id, &a);
        EvidenceSubmitted {
            id,
            milestone,
            evidence,
        }
        .publish(&env);
        Ok(())
    }

    /// The buyer approves the exact evidence they reviewed, which pays the
    /// seller in the same transaction. If the seller replaced the evidence in
    /// the meantime, the hash no longer matches and nothing is paid.
    pub fn approve(env: Env, id: u64, milestone: u32, evidence: BytesN<32>) -> Result<(), Error> {
        let mut a = load(&env, id)?;
        a.buyer.require_auth();
        let mut m = funded_milestone(&a, milestone)?;
        if m.status != MilestoneStatus::Submitted {
            return Err(Error::WrongMilestoneState);
        }
        if m.evidence != Some(evidence) {
            return Err(Error::EvidenceMismatch);
        }
        let amount = m.amount;
        m.status = MilestoneStatus::Released;
        settle(&env, id, &mut a, milestone, m);
        pay(&env, &a.asset, &a.seller, amount);
        Released {
            id,
            milestone,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Returns a milestone to the buyer. The buyer can do this once the
    /// deadline passes with nothing submitted; the seller can do it any time
    /// before release.
    pub fn refund(env: Env, id: u64, milestone: u32, caller: Address) -> Result<(), Error> {
        caller.require_auth();
        let mut a = load(&env, id)?;
        let mut m = funded_milestone(&a, milestone)?;
        if caller == a.seller {
            if !matches!(
                m.status,
                MilestoneStatus::Pending | MilestoneStatus::Submitted
            ) {
                return Err(Error::WrongMilestoneState);
            }
        } else if caller == a.buyer {
            if m.status != MilestoneStatus::Pending {
                return Err(Error::WrongMilestoneState);
            }
            if env.ledger().timestamp() <= m.deadline {
                return Err(Error::NotExpired);
            }
        } else {
            return Err(Error::NotAParty);
        }
        let amount = m.amount;
        m.status = MilestoneStatus::Refunded;
        settle(&env, id, &mut a, milestone, m);
        pay(&env, &a.asset, &a.buyer, amount);
        Refunded {
            id,
            milestone,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Either party freezes a milestone. `approve` and `refund` then stop
    /// working for it until the dispute is settled.
    pub fn dispute(env: Env, id: u64, milestone: u32, caller: Address) -> Result<(), Error> {
        caller.require_auth();
        let mut a = load(&env, id)?;
        if caller != a.buyer && caller != a.seller {
            return Err(Error::NotAParty);
        }
        let mut m = funded_milestone(&a, milestone)?;
        if !matches!(
            m.status,
            MilestoneStatus::Pending | MilestoneStatus::Submitted
        ) {
            return Err(Error::WrongMilestoneState);
        }
        // An undelivered, expired milestone belongs to the buyer's refund path;
        // the seller cannot use a dispute to hold it up.
        if caller == a.seller
            && m.status == MilestoneStatus::Pending
            && env.ledger().timestamp() > m.deadline
        {
            return Err(Error::Expired);
        }
        m.status = MilestoneStatus::Disputed;
        m.disputed_at = env.ledger().timestamp();
        a.milestones.set(milestone, m);
        save(&env, id, &a);
        Disputed {
            id,
            milestone,
            by: caller,
        }
        .publish(&env);
        Ok(())
    }

    /// The agreed arbiter splits a disputed milestone between the two parties.
    pub fn resolve(env: Env, id: u64, milestone: u32, to_seller: i128) -> Result<(), Error> {
        let mut a = load(&env, id)?;
        a.arbiter.require_auth();
        let m = funded_milestone(&a, milestone)?;
        if m.status != MilestoneStatus::Disputed {
            return Err(Error::WrongMilestoneState);
        }
        if to_seller < 0 || to_seller > m.amount {
            return Err(Error::InvalidAmount);
        }
        split(&env, id, &mut a, milestone, m, to_seller);
        Ok(())
    }

    /// Splits a disputed milestone evenly if the arbiter never ruled.
    pub fn resolve_timeout(
        env: Env,
        id: u64,
        milestone: u32,
        caller: Address,
    ) -> Result<(), Error> {
        caller.require_auth();
        let mut a = load(&env, id)?;
        if caller != a.buyer && caller != a.seller {
            return Err(Error::NotAParty);
        }
        let m = funded_milestone(&a, milestone)?;
        if m.status != MilestoneStatus::Disputed {
            return Err(Error::WrongMilestoneState);
        }
        if env.ledger().timestamp() <= m.disputed_at + ARBITER_TIMEOUT_SECS {
            return Err(Error::NotExpired);
        }
        let half = m.amount / 2;
        split(&env, id, &mut a, milestone, m, half);
        Ok(())
    }

    pub fn get(env: Env, id: u64) -> Result<Agreement, Error> {
        load(&env, id)
    }
}

#[cfg(test)]
mod test;
