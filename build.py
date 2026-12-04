from pathlib import Path
import json
root=Path(__file__).parent
rounds=json.loads((root/'rounds.json').read_text(encoding='utf-8'))
assert len(rounds)==75 and [x['number'] for x in rounds]==list(range(1,76))
encoded=json.dumps(rounds,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
(root/'index.html').write_text((root/'index.template.html').read_text(encoding='utf-8').replace('__ROUNDS_JSON__',encoded),encoding='utf-8')
