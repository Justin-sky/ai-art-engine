"""Read only the two INTL configuration roots. Store numeric values and source paths, never game binaries."""
import argparse
import base64
import collections
import gzip
import hashlib
import json
import math
import re
import sqlite3
from pathlib import Path
import openpyxl

NUMBER = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:e[+-]?[0-9]+)?%?", re.I)
SECRET = re.compile(r"api_?key|private_?key|password|credentials?|secret|access_?token|authorization",re.I)
ID = re.compile(r"^[\w.:-]{1,70}$")
MAX_INTEGER = 9007199254740991

def dumps(v):
    return json.dumps(v, ensure_ascii=False, allow_nan=False, separators=(",", ":"))

def file_id(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()

def name_of(v, i):
    text = str(v).strip() if v is not None else ''
    return text if ID.fullmatch(text) else str(i)

class Pack:
    def __init__(self, source, name, kind, sha):
        self.meta = dict(source=source, name=name, layer=kind, sha=sha, skipped=0, strings=0,
                         total=0, flags=0, formulas=0, cached=0, exact=0, rows=0, columns=0, warning='', normalized=[])
        self.cols = {}
        self.rows = []
        self.values = []
        self.fields = collections.defaultdict(list)
        self.minrow = 0

    def add(self, path, val, structured=False):
        m = self.meta
        if val is None or SECRET.search(path):
            return
        if isinstance(val, bool):
            m['flags'] += 1
            return
        if isinstance(val, dict):
            for k, v in val.items():
                self.add(path+'.'+k if path else k, v)
            return
        if isinstance(val, (list,tuple)):
            for i, v in enumerate(val):
                self.add(path+'['+str(i)+']', v)
            return
        if isinstance(val, str):
            val = val.strip()
            if not val:
                return
            if not NUMBER.fullmatch(val):
                if structured and len(val) < 1000000:
                    if val[0] in '[{':
                        try:
                            raw = re.sub(r'([,{]\s*)([A-Za-z_][\w#.-]*)(\s*:)',r'\1"\2"\3',val)
                            if re.search(r'}\s*,\s*{',raw) and raw.startswith('{'):
                                raw='['+raw.rstrip(',')+']'
                            self.add(path,json.loads(raw))
                        except (ValueError,RecursionError):
                            m['skipped'] += 1
                    elif ',' in val and all(NUMBER.fullmatch(x.strip()) for x in val.split(',')):
                        self.add(path,val.split(','))
                    elif re.search(r'[0-9]',val) and val.startswith('"'):
                        try:
                            self.add(path,json.loads('['+val+']'))
                        except ValueError:
                            m['skipped'] += 1
                    elif re.match(r'^[+-]?[0-9]',val):
                        m['skipped'] += 1
                return
            m['strings'] += 1
            n = float(val[:-1])/100 if val.endswith('%') else float(val)
        elif isinstance(val, (float,int)):
            n = val
        else:
            return
        if not math.isfinite(n):
            m['skipped'] += 1
            return
        if abs(n)>MAX_INTEGER:
            m['exact']+=1
            val=str(val)
        col = self.cols.setdefault(path,len(self.cols))
        self.values.extend([col,val])
        self.fields[col].append(n)
        m['total'] += 1

    def endrow(self, label, row):
        if self.values:
            self.rows.append([str(label),row,self.values])
            self.values = []

    def finish(self, db, dest):
        m = self.meta
        m['rows'] = len(self.rows)
        m['columns'] = len(self.cols)
        data = dumps(dict(fields=list(self.cols),rows=self.rows)).encode()
        m['expanded'] = len(data)
        m['packed'] = base64.b64encode(gzip.compress(data,5,mtime=0)).decode()
        ix=len(dest)
        db.execute("insert into dataset values(?,?,?,?,?,?,?,?,?,?)",
                   (ix, m['layer'],m['source'],m['name'],m['rows'],m['total'],m['strings'],m['skipped'],m['warning'],m['sha']))
        for path,key in self.cols.items():
            ns=self.fields[key]
            db.execute("insert into field values(?,?,?,?,?,?,?)",(ix,key,path,len(ns),min(ns),max(ns),sum(ns)/len(ns)))
        def cells():
            for label,row,entries in self.rows:
                for i in range(0,len(entries),2):
                    raw=entries[i+1]
                    num=float(raw[:-1])/100 if isinstance(raw,str) and raw.endswith('%') else raw
                    yield (ix,row,label,entries[i],num,raw if isinstance(raw,str) else None)
        db.executemany('insert into cell values(?,?,?,?,?,?)',cells())
        dest.append(m)

def extract_config(file, root, db, dest):
    p=Pack(file.relative_to(root).as_posix(),file.stem,'config',file_id(file))
    text=file.read_text(encoding='utf-8-sig').strip()
    obj, end=json.JSONDecoder().raw_decode(text)
    if text[end:].strip():
        if file.name!='function_unlock.txt':
            raise ValueError('Unexpected trailing configuration data')
        p.meta['warning']='Trailing fragment after JSON at offset '+str(end)+' · '+str(len(text)-end)+' chars'
        p.meta['skipped'] += 1
    for i,row in enumerate(obj['array']):
        p.add('',row)
        p.endrow(name_of(row.get('id',row.get('codeId')) if isinstance(row,dict) else None,i),i)
    p.meta['records']=len(obj['array'])
    p.finish(db,dest)

def extract_design(file,root,db,dest):
    doc=openpyxl.load_workbook(file,read_only=True,data_only=False,keep_links=False)
    cached=openpyxl.load_workbook(file,read_only=True,data_only=True,keep_links=False)
    sha=file_id(file)
    try:
        for sheet in doc.worksheets:
            p=Pack(file.relative_to(root).as_posix(),sheet.title,'design',sha)
            headers={}
            for index,(row,results) in enumerate(zip(sheet.iter_rows(),cached[sheet.title].iter_rows(),strict=True),1):
                if index==2:
                    headers={j:str(c.value)[:100] for j,c in enumerate(row) if isinstance(c.value,str)}
                for j,c in enumerate(row):
                    if c.value is None:
                        continue
                    k=headers.get(j,'') if index>2 else ''
                    field=c.column_letter+(' · '+k if k else '')
                    if c.data_type=='f':
                        p.meta['formulas']+=1
                        cell=results[j]
                        if isinstance(cell.value,(int,float)) and not isinstance(cell.value,bool):
                            p.add(field+' [cached]',cell.value)
                            p.meta['cached']+=1
                        continue
                    val=c.value
                    if isinstance(val,str) and index>2 and ('#{}' in k or '#[]' in k):
                        # Keep positions in incomplete arrays, never fill a missing number with zero.
                        fixed=val.strip()
                        if fixed.endswith(',}') and fixed.startswith('{'):
                            fixed=fixed[:-2]+'}'
                        elif re.fullmatch(r'[0-9.,\s+-]+,',fixed):
                            fixed=fixed[:-1]
                        elif re.fullmatch(r'\[[0-9.,\s+-]+\]',fixed):
                            fixed=re.sub(r'(?<=[,\[])00(?=[,\]])','0',fixed).replace(',,',',null,')
                        if fixed!=val.strip():
                            p.meta['normalized'].append(dict(cell=c.coordinate,original=val,normalized=fixed))
                            val=fixed
                    p.add(field,val,('#{}' in k or '#[]' in k) and index>2)
                p.endrow(name_of(row[0].value if row else None,index),index)
            p.finish(db,dest)
    finally:
        doc.close()
        cached.close()

def main():
    cli=argparse.ArgumentParser()
    cli.add_argument('root',type=Path)
    cli.add_argument('out',type=Path)
    args=cli.parse_args()
    root=args.root.resolve(strict=True)
    out=args.out.resolve()
    if out.is_relative_to(root):
        raise ValueError('Output must be outside the game project')
    out.mkdir(parents=True,exist_ok=True)
    dest=[]
    path=out/'INTL.sqlite'
    with path.open('xb'):
        pass
    db=sqlite3.connect(path)
    db.executescript("""
      create table dataset(id integer primary key,layer text,path text,name text,rows integer,cells integer,numeric_strings integer,skipped integer,warning text,sha256 text);
      create table field(dataset integer,col integer,path text,n integer,minimum real,maximum real,mean real,primary key(dataset,col)) without rowid;
      create table cell(dataset integer,row_number integer,row_id text,col integer,value numeric,raw_string text);
      create view numbers as select d.layer,d.name,d.path source,c.row_number,c.row_id,f.path field,c.value,c.raw_string from cell c join dataset d on d.id=c.dataset join field f on f.dataset=c.dataset and f.col=c.col;
    """)
    for folder,glob,extract in [('Res/Config/INTL','*.txt',extract_config),('Assets/ExcelConfig/INTL','*.xlsx',extract_design)]:
        base=root/folder
        if base.resolve()!=base or not base.is_dir():
            raise ValueError(folder)
        files=sorted(f for f in base.glob(glob) if not f.name.startswith('~$'))
        print('lock files skipped',len(list(base.glob('~$*.xlsx'))))
        for i,file in enumerate(files):
            if file.resolve()!=file or not file.is_file():
                raise ValueError(file.name)
            extract(file,root,db,dest)
            if i%50==0:
                print(folder, i+1, '/', len(files), flush=True)
        db.commit()
    db.executescript('create index by_field on cell(dataset,col,row_number); create index by_row on cell(dataset,row_number);')
    for layer in ('config','design'):
        selected=[q for q in dest if q['layer']==layer]
        print(layer,len(selected),'sets',len(set(q['source'] for q in selected)),'files',
              {k:sum(x.get(k,0) for x in selected) for k in ['total','strings','skipped','rows','records','columns','formulas','cached','exact']},
              'max expansion',max(q['expanded'] for q in selected))
    with (out/'INTL.datasets.json').open('x',encoding='utf-8') as f:
        json.dump(dest,f,ensure_ascii=False,separators=(',',':'))
    with (out/'INTL.coverage.json').open('x',encoding='utf-8') as f:
        json.dump([{k:v for k,v in row.items() if k!='packed'} for row in dest],f,ensure_ascii=False,indent=2)
    db.close()

if __name__=='__main__':
    main()
