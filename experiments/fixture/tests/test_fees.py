import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ledger.fees import fee_cents, net_after_fee
from ledger.ledger import Ledger


class FeeTests(unittest.TestCase):
    def test_round_half_up(self):
        self.assertEqual(fee_cents(1050, 100), 11)   # 10.5 cents -> 11

    def test_round_down_below_half(self):
        self.assertEqual(fee_cents(1049, 100), 10)   # 10.49 cents -> 10

    def test_exact(self):
        self.assertEqual(fee_cents(10_000, 250), 250)

    def test_net(self):
        self.assertEqual(net_after_fee(1050, 100), 1039)

    def test_ledger_pay_conserves_money(self):
        l = Ledger(); l.open("a"); l.open("b")
        fee = l.pay("a", "b", 1050, 100)
        self.assertEqual(l.accounts["a"].balance_cents + l.accounts["b"].balance_cents + fee, 0)
        self.assertEqual(fee, 11)


if __name__ == "__main__":
    unittest.main()
