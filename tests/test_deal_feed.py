import unittest
from datetime import datetime,timedelta,timezone
from scripts.deal_feed import normalize,rank

NOW=datetime(2026,12,31,10,tzinfo=timezone.utc)
def item(**changes):
    data={"asin":"B000000001","title":"Test fixture - not a real deal","category":"Kitchen","currency":"USD","price":25,"reference_price":50,"reference_basis":"90-day median","in_stock":True,"checked_at":NOW.isoformat()}
    return data|changes

class DealTests(unittest.TestCase):
    def test_filters_unverified(self):
        variants=[{"in_stock":False},{"reference_basis":"list price"},{"price":47},{"price":-1},{"price":float("nan")},{"currency":"KRW"},{"category":"Other"},{"category":[]},{"reference_basis":{}},{"checked_at":(NOW-timedelta(hours=2)).isoformat()},{"checked_at":(NOW+timedelta(hours=2)).isoformat()},{"expires_at":NOW.isoformat()}]
        for v in variants:
            with self.subTest(v=v): self.assertIsNone(normalize(item(**v),NOW))
    def test_limit_and_dedup(self):
        entries=[item(asin=f"B{i:09}",price=30+i) for i in range(12)]
        entries+=[item(asin="B000000000",price=10)]
        result=rank(entries,NOW)
        self.assertEqual(len(result),10)
        self.assertEqual(len({d["asin"] for d in result}),10)
        self.assertEqual(result[0]["price"],10)
    def test_expiry_and_image_permission(self):
        _,d=normalize(item(image_url="https://example.com/image.png"),NOW)
        self.assertNotIn("image_url",d)
        self.assertEqual(d["expires_at"],(NOW+timedelta(hours=1)).isoformat())
        _,d=normalize(item(image_url="https://example.com/image.png",image_display_authorized=True),NOW)
        self.assertIn("image_url",d)
    def test_optional_demand(self):
        high=item(asin="B000000002",monthly_demand=100000)
        self.assertEqual(rank([item(),high],NOW)[0]["asin"],high["asin"])

if __name__=="__main__":unittest.main()
