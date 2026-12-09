"""The ledger applies payments and fees to accounts."""
from .accounts import Account
from .fees import fee_cents


class Ledger:
    def __init__(self) -> None:
        self.accounts: dict[str, Account] = {}

    def open(self, account_id: str) -> Account:
        self.accounts[account_id] = Account(account_id)
        return self.accounts[account_id]

    def pay(self, src: str, dst: str, amount_cents: int, bps: int = 0) -> int:
        fee = fee_cents(amount_cents, bps)
        self.accounts[src].post(-amount_cents, f"pay {dst}")
        self.accounts[dst].post(amount_cents - fee, f"from {src}")
        return fee
