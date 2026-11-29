import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fixture} from './fixture.mjs';
import {renderReport} from '../../src/report/model.ts';
const out=process.argv[2]||'/tmp/tt-report';
mkdirSync(out,{recursive:true});
for(const mode of ['venue-public','team-public','operations-internal']) writeFileSync(join(out,mode+'.html'),renderReport(fixture(),mode,true));
