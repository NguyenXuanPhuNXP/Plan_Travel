import unittest
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from model_runtime import combine_relevance_scores

class RelevanceScoreTests(unittest.TestCase):
    def test_user_need_improves_fit_score(self):
        match = combine_relevance_scores(0.75, 0.5, 0.0, 0.0, need_fit=1.0)
        miss = combine_relevance_scores(0.75, 0.5, 0.0, 0.0, need_fit=0.0)
        self.assertGreater(match, miss)

    def test_budget_fit_changes_rank_score_when_known(self):
        within = combine_relevance_scores(0.75, 0.5, 0.0, 0.0, budget_fit=1.0)
        over = combine_relevance_scores(0.75, 0.5, 0.0, 0.0, budget_fit=0.0)
        self.assertGreater(within, over)

    def test_unknown_budget_does_not_add_a_budget_weight(self):
        baseline = combine_relevance_scores(0.75, 0.5, 0.0, 0.0)
        unknown = combine_relevance_scores(0.75, 0.5, 0.0, 0.0, budget_fit=None)
        self.assertLess(abs(baseline - unknown), 1e-9)

if __name__ == '__main__': unittest.main()
