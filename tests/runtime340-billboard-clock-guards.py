"""Pure controls for the retained reference assertions; not browser evidence."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('billboard_reference',ROOT/'tests/support/runtime339-reference/biz/biz_qa/verify_biz.py')
qa=importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)


class Page:
    def evaluate(self,*args):
        return True


def trace(count=7,gap=32021,bad_bucket=False):
    rows=[]
    for index in range(count):
        for code in ['Billboard','P1']:
            rows.append({'nativeId':code,'at':index*gap,'targeting':{
                'refresh_bucket':['wrong'if bad_bucket and index==count-1 else qa.expected_bucket(index)],
                'refresh_count':[str(index)],'position':[code]}})
    return rows


class RetainedBillboardGuards(unittest.TestCase):
    def run_trace(self,rows,network=0):
        page=Page();initial=trace(1)
        with patch.object(qa,'initial',return_value=page),patch.object(qa,'rows',side_effect=[initial,initial,rows]),\
             patch.object(qa,'check_initial'),patch.object(qa,'advance'):
            qa.billboard(None,'',{'width':390,'networkAttempts':network})

    def test_original_seven_calls_pass(self):
        self.run_trace(trace())

    def test_missing_or_added_calls_rejected(self):
        for count in [6,8]:
            with self.subTest(count=count),self.assertRaisesRegex(AssertionError,'expected 7 total'):
                self.run_trace(trace(count))

    def test_premature_and_late_intervals_rejected(self):
        for gap in [29999,35000]:
            with self.subTest(gap=gap),self.assertRaisesRegex(AssertionError,'unexpected refresh interval'):
                self.run_trace(trace(gap=gap))

    def test_wrong_bucket_rejected(self):
        with self.assertRaisesRegex(AssertionError,'incorrect legacy bucket'):
            self.run_trace(trace(bad_bucket=True))

    def test_network_guard_preserved(self):
        with self.assertRaisesRegex(AssertionError,'Attempted network access'):
            self.run_trace(trace(),network=1)


if __name__=='__main__':
    unittest.main()
