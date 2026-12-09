#!/usr/bin/env python3
# Applique les migrations manquantes (supabase/migrations) au projet distant via l'API de gestion Supabase.
# Usage : python3 scripts/apply-migrations.py supabase/migrations   (jeton Supabase injecté par le proxy de la session)
import json,os,sys,urllib.request,glob
REF='ielxrxhkfmffzwbuujsu'
def q(sql):
    req=urllib.request.Request(f'https://api.supabase.com/v1/projects/{REF}/database/query',data=json.dumps({'query':sql}).encode(),headers={'Content-Type':'application/json','Authorization':'Bearer proxy-injected'},method='POST')
    try:
        with urllib.request.urlopen(req,timeout=300) as r: return True,r.read().decode()[:300]
    except urllib.error.HTTPError as e: return False,e.read().decode()[:1500]
ok,out=q("create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text); select coalesce(json_agg(version),'[]') v from supabase_migrations.schema_migrations")
done=set(json.loads(out)[0]['v']) if ok else set()
for f in sorted(glob.glob(sys.argv[1]+'/*.sql')):
    base=os.path.basename(f); ver,name=base[:-4].split('_',1)
    if ver in done: continue
    sql=open(f).read()
    ok,out=q('begin;\n'+sql+f"\ninsert into supabase_migrations.schema_migrations(version,name) values ('{ver}','{name}');\ncommit;")
    print(('OK  ' if ok else 'ERR ')+base, '' if ok else out)
    if not ok: break
