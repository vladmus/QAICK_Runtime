import {expect, it} from 'vitest';
import {readDataSource, selectDataValue, prepareDataSources, type FileRequirement} from './data-source.js';

it('keeps CSV fields as strings and follows names across reordered columns', () => {
  const rows = readDataSource('\uFEFFcountry,customerId,note\r\nCanada,001,"line, one\r\n""two"""\r\nItaly,002,\r\n','csv');
  expect(rows).toEqual([{country:'Canada',customerId:'001',note:'line, one\r\n"two"'},{country:'Italy',customerId:'002',note:''}]);
  expect(selectDataValue(rows,[0,'customerId'],'string')).toBe('001');
  expect(() => selectDataValue(rows,[0,'customerId'],'number')).toThrow('number');
  expect(() => selectDataValue(rows,[0,'renamed'])).toThrow('renamed');
});

it('handles empty collections separately from missing or wrong collection inputs', () => {
  for (const rows of [readDataSource('id,name\n','csv'),readDataSource('[]','json')]) {
    expect(selectDataValue(rows,[],'collection')).toEqual([]);
    expect(() => selectDataValue(rows,[0])).toThrow('index');
  }
  expect(() => selectDataValue(null,[],'collection')).toThrow('collection');
});

it('keeps literal fields distinct and never resolves inherited properties', () => {
  const row = readDataSource('{"payment.id":7,"payment":{"id":42},"orders":[false,0,null]}','json');
  expect(selectDataValue(row,['payment.id'])).toBe(7);
  expect(selectDataValue(row,['payment','id'])).toBe(42);
  expect(selectDataValue(row,['orders',0],'boolean')).toBe(false);
  expect(selectDataValue(row,['orders',1],'number')).toBe(0);
  expect(selectDataValue(row,['orders',2])).toBeNull();
  for (const key of ['constructor','__proto__','toString']) expect(() => selectDataValue(row,[key])).toThrow();
  expect(() => selectDataValue(row,['orders','length'])).toThrow();
});

it.each(['x,x\n1,2', 'x,\n1,2','x\n"a','x\n"a"b','x\na"b','x,y\n1'])('rejects malformed CSV %s', text => {
  expect(() => readDataSource(text,'csv')).toThrow();
});
it.each(['1e999', 'not valid private data', ''])('does not echo invalid JSON', text => {
  expect(() => readDataSource(text,'json')).toThrow(/^Invalid JSON data source$/);
});

const customers: FileRequirement = {
  identity:'resolved',file:'customers.csv',reader:{format:'csv',headers:true},
  input:'Customers',path:[],expected:'collection',
  items:[{input:'Create Customer.id',path:['id'],expected:'string'}]
};
it('reads once per resolved file and rechecks on the next preparation', async () => {
  let count = 0;
  const read = async () => ++count === 1 ? 'id,country\n001,CA' : 'country,note,id\nIT,x,002';
  const id: FileRequirement = {...customers,file:'./customers.csv',path:[0,'id'],expected:'string',items:[]};
  const first = await prepareDataSources([customers,id],read);
  expect(count).toBe(1);
  expect(await prepareDataSources([id,customers],read)).toEqual(['002',[{country:'IT',note:'x',id:'002'}]]);
  expect(count).toBe(2);
  expect(first).toEqual([[{id:'001',country:'CA'}],'001']);
});
it('checks required headers even if there are no rows', async () => {
  await expect(prepareDataSources([customers],async ()=>'id\n')).resolves.toEqual([[]]);
  await expect(prepareDataSources([customers],async ()=>'other\n')).rejects.toThrow(/customers.csv.*Create Customer.id.*id/);
});
it('validates nested fields in every item and accepts empty JSON collections', async () => {
  const json: FileRequirement = {...customers,reader:{format:'json'},file:'nested.json',
    items:[{input:'orders',path:['orders'],expected:'collection',items:customers.items}]};
  await expect(prepareDataSources([json],async ()=>'[{"orders":[]}]')).resolves.toEqual([[{orders:[]}]]);
  await expect(prepareDataSources([json],async ()=>'[{"orders":[{"id":"001"},{"id":3}]}]')).rejects.toThrow(/nested.json.*Create Customer.id.*string/);
});
it('names the file and affected input on failed access or parse',async()=>{
  await expect(prepareDataSources([customers],async()=>{throw new Error('private');})).rejects.toThrow('customers.csv: Customers: unable to read file');
  await expect(prepareDataSources([customers],async()=>'"')).rejects.toThrow(/customers.csv: Customers: Unclosed/);
});
