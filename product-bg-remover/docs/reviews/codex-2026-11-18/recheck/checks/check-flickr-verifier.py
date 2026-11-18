import sys
"""Offline false-positive probe; never contacts Flickr or alters the real record."""
from pathlib import Path
import csv, importlib.util, json, tempfile
root=Path(sys.argv[1] if len(sys.argv)>1 else Path.cwd()).resolve()
out=Path(sys.argv[2] if len(sys.argv)>2 else Path(__file__).resolve().parents[1]/'evidence').resolve();out.mkdir(parents=True,exist_ok=True)
spec=importlib.util.spec_from_file_location('source_check',root/'scripts/check_flickr_sources.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as d:
    probe=Path(d);(probe/'evaluation').mkdir()
    with (probe/'evaluation/sources.csv').open('w',newline='',encoding='utf8') as f:
        writer=csv.DictWriter(f,fieldnames=['asset_id','source_url','license']);writer.writeheader()
        writer.writerow({'asset_id':'fixture','source_url':'https://www.flickr.com/photos/example/12345','license':'CC BY 2.0'})
    module.ROOT=probe
    module.fetch=lambda url:('https://www.flickr.com/photos/example/12345','<meta property="og:title" content="Fixture"><script>{"license":"https://creativecommons.org/licenses/by-nc-nd/2.0/"}</script>')
    module.main()
    result=json.loads((probe/'evaluation/sources_verification.json').read_text('utf8'))
    assert result['fixture']['status']=='verified'
    (out/'flickr-verifier-probe.json').write_text(json.dumps({'offline_fixture':True,'result':result,'problem':'Recorded BY vs page BY-NC-ND mismatch, missing author, yet status=verified. This is not a finding about any actual Flickr photo.'},ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps(result,ensure_ascii=False))
