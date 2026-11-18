import sys
from pathlib import Path
import importlib.util, json, subprocess, tempfile
root=Path(sys.argv[1] if len(sys.argv)>1 else Path.cwd()).resolve()
out=Path(sys.argv[2] if len(sys.argv)>2 else Path(__file__).resolve().parents[1]/'evidence').resolve();out.mkdir(parents=True,exist_ok=True)
spec=importlib.util.spec_from_file_location('submission',root/'scripts/make_submission.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
source_paths=[]
for f in m.git_files():
    rel=f.relative_to(root)
    if set(rel.parts)&m.EXCLUDE_DIRS or rel.name in m.EXCLUDE_FILES or rel.parts[0] in ('evaluation','evidence'):continue
    source_paths.append(rel.as_posix())
assert 'scripts/evaluate_masks.py' in source_paths and not any(s.startswith('evaluation/') for s in source_paths)
with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as d:
    package=Path(d);(package/'source/scripts').mkdir(parents=True);(package/'evaluation').mkdir()
    import shutil
    shutil.copy2(root/'scripts/evaluate_masks.py',package/'source/scripts/evaluate_masks.py')
    shutil.copy2(root/'evaluation/manifest.csv',package/'evaluation/manifest.csv')
    check=subprocess.run([__import__('sys').executable,'scripts/evaluate_masks.py','--manifest','evaluation/manifest.csv','--out-dir','evaluation/results-real/metrics'],cwd=package/'source',capture_output=True,text=True)
    assert check.returncode!=0 and 'manifest.csv' in check.stderr
    result={'method':'Minimal layout reproduction from make_submission.py source inclusion rule; report conversion and full ZIP generation were not run','source_includes_evaluation':False,'actual_manifest':'evaluation/manifest.csv','documented_cwd':'source','documented_manifest_resolves_to':'source/evaluation/manifest.csv','documented_command_returncode':check.returncode,'stderr':check.stderr.strip(),'run_eval_hardcodes':'ROOT/evaluation/real/cases.json'}
    (out/'submission-layout-probe.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps(result,ensure_ascii=False,indent=2))
