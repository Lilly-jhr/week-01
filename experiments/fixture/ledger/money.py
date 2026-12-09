"""Money helpers. All amounts are integer cents."""


def to_cents(amount: str) -> int:
    """Parse a decimal string like '12.34' into cents."""
    whole, _, frac = amount.partition(".")
    frac = (frac + "00")[:2]
    sign = -1 if whole.startswith("-") else 1
    return sign * (abs(int(whole or "0")) * 100 + int(frac))


def fmt(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    cents = abs(cents)
    return f"{sign}{cents // 100}.{cents % 100:02d}"
