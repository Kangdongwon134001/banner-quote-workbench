"""Aggregate public files locally. No business names or addresses are emitted."""
import csv
import hashlib
import io
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = [('15067209', '대전 동구', '2026-07-23'), ('3055405', '부산 금정구', '2026-03-18'),
           ('3072017', '부산 기장군', '2026-07-21'), ('3039595', '부산 연제구', '2024-10-01'),
           ('15061012', '인천 미추홀구', '2024-07-30')]

def summarize(path):
    raw = path.read_bytes()
    for encoding in ('utf-8-sig', 'cp949'):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ValueError('CSV 인코딩을 확인해 주세요.')
    reader = csv.DictReader(io.StringIO(text))
    records = list(reader)
    if '업소명' not in (reader.fieldnames or []):
        raise ValueError('업소명 열이 없습니다.')
    content = '영업 내용' in reader.fieldnames
    descriptions = [r.get('영업 내용', '') or '' for r in records]
    return {'rows': len(records), 'name_banner': sum('현수막' in (r['업소명'] or '') for r in records),
            'content_banner': sum('현수막' in d for d in descriptions) if content else None,
            'content_banner_production': sum('현수막' in d and ('제작' in d or '출력' in d) for d in descriptions) if content else None,
            'sha256': hashlib.sha256(raw).hexdigest(), 'encoding': encoding}

def main():
    result = []
    for id_, region, date in SOURCES:
        data = summarize(ROOT / '.local' / f'public-{id_}.csv')
        result.append({'id': id_, 'region': region, 'date': date, **data})
    output = json.dumps(result, ensure_ascii=False, indent=2)
    (ROOT / 'research' / 'market-aggregate.json').write_text(output + '\n', encoding='utf-8')
    print(output)

if __name__ == '__main__':
    main()
