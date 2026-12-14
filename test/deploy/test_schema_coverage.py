import re,unittest,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
class SchemaCoverage(unittest.TestCase):
 def test_model_column_coverage(self):
  ddl=''.join(f.read_text() for f in sorted((ROOT/'migrations').glob('*.sql')))
  schema=(ROOT/'scripts/domain-schema.ts').read_text().split('export const DOMAIN_SCHEMA = ',1)[1].split(' as const',1)[0]
  tables=json.loads(schema)
  for f in (ROOT/'src').rglob('*.model.ts'):
   code=f.read_text();table=re.search(r"tableName: '([^']+)'",code).group(1)
   self.assertIn(table,tables)
   for name in re.findall(r'@Column\(\{[^\n]+\}\)\s*declare (\w+):',code):
    column=re.sub(r'[A-Z]',lambda m:'_'+m.group().lower(),name)
    self.assertIn(column,tables[table],f'{table}.{column}')
   if table!='research':self.assertIn('CREATE TABLE public.'+table+' (',ddl)
 def test_lock_matches_manifest(self):
  package=json.loads((ROOT/'package.json').read_text());lock=json.loads((ROOT/'package-lock.json').read_text())['packages']
  for section in ('dependencies','devDependencies'):
   self.assertEqual(package[section],lock[''][section])
   for name in package[section]:self.assertIn('node_modules/'+name,lock)
 def test_migration_history(self):
  import hashlib
  manifest=json.loads((ROOT/'config/historical-migrations.json').read_text())
  for filename,sha in manifest.items():self.assertEqual(hashlib.sha256((ROOT/'migrations'/filename).read_bytes()).hexdigest(),sha)
