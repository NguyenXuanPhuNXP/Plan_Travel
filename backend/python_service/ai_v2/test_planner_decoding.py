import json
import unittest
from ai_v2.model_runtime import PlannerJsonConstraint

class Tokens:
    eos_token_id = 0
    def encode(self, text, add_special_tokens=False): return [ord(c) for c in text]

class Input(list):
    def __getitem__(self, key):
        result = super().__getitem__(key)
        return Input(result) if isinstance(key, slice) else result
    def tolist(self): return list(self)

def decode(payload):
    decoder = PlannerJsonConstraint(Tokens(), payload, 0)
    tokens = Input()
    for _ in range(decoder.token_budget):
        allowed = decoder.allowed(0, tokens)
        token = min(allowed)
        if token == 0: return json.loads(''.join(map(chr,tokens)))
        tokens.append(token)
    raise AssertionError('Token budget truncated JSON')

class PlannerDecodingTests(unittest.TestCase):
    def request(self):
        rows = [{'id':str(i),'category':kind,'subcategory':sub} for i,(kind,sub) in enumerate(
            [('tourism','viewpoint')]*10 + [('catering','restaurant')]*8 + [('catering','cafe')]*4)]
        return {'days':2,'maxStopsPerDay':8,'candidateLocations':rows}

    def test_two_days_unique_ids_and_roles(self):
        request = self.request()
        result = decode(request)
        ids = [x for day in result['days'] for x in day['locationIds']]
        self.assertEqual(len(result['days']),2)
        self.assertEqual(len(ids),12)
        self.assertEqual(len(set(ids)),12)
        by_id = {row['id']:row for row in request['candidateLocations']}
        for day in result['days']:
            types = [by_id[x]['subcategory'] for x in day['locationIds']]
            self.assertEqual(types.count('viewpoint'),3)
            self.assertEqual(types.count('restaurant'),2)
            self.assertEqual(types.count('cafe'),1)

    def test_keep_drop_similar_and_cap(self):
        request = self.request()
        request.update(keepIds=['21'],selectedIds=['20'],dropIds=['0'],similarIds=['1'],maxStopsPerDay=3)
        result = decode(request)
        ids = [x for day in result['days'] for x in day['locationIds']]
        self.assertTrue({'20','21'} <= set(ids))
        self.assertFalse({'0','1'} & set(ids))
        self.assertTrue(all(len(d['locationIds'])<=3 for d in result['days']))

    def test_short_candidate_pool_remains_valid(self):
        request=self.request();request['candidateLocations']=request['candidateLocations'][:3]
        result=decode(request)
        self.assertEqual([len(d['locationIds']) for d in result['days']],[2,1])

    def test_required_over_capacity_rejected(self):
        request=self.request();request.update(days=1,maxStopsPerDay=1,keepIds=['1','2'])
        with self.assertRaisesRegex(ValueError,'CAPACITY'): decode(request)

class PlannerFailureTests(unittest.TestCase):
    def test_generation_errors_are_not_replaced_by_rule_plans(self):
        from unittest.mock import patch
        from fastapi import HTTPException
        from ai_v2.app import generate_plan, revise_plan
        from ai_v2.schemas import PlannerRequest
        req = PlannerRequest(region='Test',days=2,candidateLocations=[{'id':'x','name':'Example'}],currentPlan={'days':[]})
        for endpoint in (generate_plan,revise_plan):
            with patch('ai_v2.app.generate_json',side_effect=RuntimeError('MODEL_INVALID_JSON')):
                with self.assertRaises(HTTPException) as caught: endpoint(req)
                self.assertEqual(caught.exception.status_code,502)

class ArtifactReadinessTests(unittest.TestCase):
    def test_lfs_pointer_is_not_reported_as_ready(self):
        import tempfile
        from pathlib import Path
        from ai_v2.model_runtime import _weights_ready
        with tempfile.TemporaryDirectory() as directory:
            Path(directory,'adapter_model.safetensors').write_text('version https://git-lfs.github.com/spec/v1\n')
            self.assertFalse(_weights_ready(directory))

if __name__ == '__main__': unittest.main()
