"""In-memory accounts."""
from dataclasses import dataclass, field


@dataclass
class Account:
    account_id: str
    balance_cents: int = 0
    history: list = field(default_factory=list)

    def post(self, delta_cents: int, memo: str) -> None:
        self.balance_cents += delta_cents
        self.history.append((delta_cents, memo))
