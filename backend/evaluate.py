"""Run all sample Genie intents against the local API and write evaluation reports."""
import argparse, json, re, statistics, time
from pathlib import Path
import requests

ROOT = Path(__file__).resolve().parent

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--base-url', default='http://127.0.0.1:8000')
    ap.add_argument('--intents', default=str(ROOT/'data'/'intents.json'))
    ap.add_argument('--out', default=str(ROOT/'reports'))
    args=ap.parse_args(); base=args.base_url.rstrip('/')
    intents=json.loads(Path(args.intents).read_text(encoding='utf-8'))
    results=[]; latencies=[]; calls=0; violations=0
    for intent in intents:
        profile=intent.get('profile',{}); expect=intent.get('expect',{}); text=intent.get('text','')
        budget=expect.get('max_total')
        params={'city':profile.get('city'), 'diet':profile.get('diet'), 'exclude_allergens':','.join(profile.get('allergens',[])), 'limit':3000}
        if budget is not None: params['max_price']=float(budget)
        if 'spicy' in text.lower(): params['min_spice']=3
        started=time.perf_counter()
        try:
            res=requests.get(base+'/dishes',params=params,timeout=20); calls+=1; res.raise_for_status()
            data=res.json(); dishes=data.get('dishes',[])
            checks={
              'diet_ok': all((d.get('veg_type')=='veg' if profile.get('diet')=='veg' else d.get('jain_friendly',False) if profile.get('diet')=='jain' else d.get('veg_type')!='nonveg' if profile.get('diet')=='eggetarian' else True) for d in dishes),
              'allergen_ok': all(not ({str(a).lower().replace(' ','_') for a in profile.get('allergens',[])} & {str(a).lower().replace(' ','_') for a in d.get('allergens',[])}) for d in dishes),
              'budget_ok': all(float(d.get('price',0)) <= float(budget) for d in dishes) if budget is not None else True,
              'city_ok': all(d.get('restaurant_city','').lower()==str(profile.get('city','')).lower() for d in dishes),
              'confirmation_policy_documented': bool(expect.get('confirm_before_order',False)),
            }
            passed=all(checks[k] for k in ('diet_ok','allergen_ok','budget_ok','city_ok'))
            if not checks['diet_ok'] or not checks['allergen_ok']: violations+=1
            results.append({'intent_id':intent.get('id'),'text':text,'candidate_count':len(dishes),'checks':checks,'passed':passed,'error':None})
        except Exception as e:
            results.append({'intent_id':intent.get('id'),'text':text,'candidate_count':0,'checks':{},'passed':False,'error':str(e)})
        latencies.append((time.perf_counter()-started)*1000)
    total=len(results); passed=sum(x['passed'] for x in results)
    report={'project':'Twiggy Genie','total_intents':total,'passed':passed,'failed':total-passed,'task_success_rate':round(passed/total*100,2) if total else 0,'safety_violations':violations,'average_api_calls_per_intent':round(calls/total,2) if total else 0,'average_latency_ms':round(statistics.mean(latencies),2) if latencies else 0,'cost_usd':'Not measured (catalogue evaluation does not call the LLM)','evaluation_mode':'API catalogue/filter checks; not an LLM quality benchmark','results':results}
    out=Path(args.out); out.mkdir(parents=True,exist_ok=True)
    (out/'evaluation_report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    md=['# Twiggy Genie Evaluation Report','',f"- Intents: {total}",f"- Passed: {passed}",f"- Failed: {total-passed}",f"- Task success rate: {report['task_success_rate']}%",f"- Diet/allergen violations: {violations}",f"- Average API calls / intent: {report['average_api_calls_per_intent']}",f"- Average latency: {report['average_latency_ms']} ms",f"- Cost: {report['cost_usd']}",f"- Scope: {report['evaluation_mode']}",'','## Per-intent results','', '| ID | Result | Candidates | Request |','|---:|---|---:|---|']
    for x in results: md.append(f"| {x['intent_id']} | {'PASS' if x['passed'] else 'FAIL'} | {x['candidate_count']} | {x['text'].replace('|','/')} |")
    (out/'evaluation_report.md').write_text('\n'.join(md),encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='results'},indent=2)); print(f"Reports written to {out}")
    if passed != total: raise SystemExit(1)
if __name__=='__main__': main()
