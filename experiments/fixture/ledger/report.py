"""Human-readable statements."""
from .money import fmt


def statement(account) -> str:
    lines = [f"Account {account.account_id}"]
    for delta, memo in account.history:
        lines.append(f"  {fmt(delta):>10}  {memo}")
    lines.append(f"  balance {fmt(account.balance_cents)}")
    return "\n".join(lines)
