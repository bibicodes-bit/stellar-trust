# Demo walkthrough

Run `npm install && npm start`, open <http://localhost:4020>, and choose **Use demo accounts**.
You get a buyer, a supplier and an arbiter, each with free Testnet XLM. Switch between them at the
bottom of the sidebar.

1. **Agree.** As the buyer, open **Agreements → New agreement → Draft agreement**. Check the three
   milestones (500, 700, 800), then **Save and review → Sign and create → Fund 2,000 XLM**.
2. **Authorize.** Open **Agents → New agent → Review agent → Authorize and fund 20 XLM**. The
   agent can spend 20 in total and 5 at a time.
3. **Submit.** Switch to **Supplier**, open the agreement, and on *Production* choose **Add
   evidence → Use a sample document → Add evidence → Submit for approval**.
4. **Verify.** Switch to **Buyer** and choose **Verify with an agent → Send agent**. The agent pays
   1 XLM through x402 and attaches the report.
5. **Settle.** Choose **Approve and pay 700 XLM**. The escrow pays the supplier.

Follow any transaction link to see it on Stellar Expert. Steps 4 and 5 are two different payments:
the agent's vault paid a service; the escrow paid the supplier.

## Also worth trying

- **Verify the same document again.** Policy refuses it as a duplicate, and nothing is signed.
- **Freeze the agent**, then ask it to verify another document.
- **Open a dispute** on *Delivery*. Approval disappears until the arbiter rules.
