"""Fee calculation. Fees are basis points (1 bp = 0.01%) of the amount, rounded half-up to the cent."""


def fee_cents(amount_cents: int, bps: int) -> int:
    # BUG: integer division truncates instead of rounding half-up.
    return amount_cents * bps // 10_000


def net_after_fee(amount_cents: int, bps: int) -> int:
    return amount_cents - fee_cents(amount_cents, bps)
