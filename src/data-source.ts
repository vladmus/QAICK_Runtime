import type {ParameterType} from '@qaick/contract';

export type JsonValue = null | boolean | number | string | JsonValue[] | {[field: string]: JsonValue};

function csvRows(text: string, headers: boolean): {value: JsonValue[]; columns?: string[]} {
  const rows: JsonValue[] = [];
  let columns: string[] | undefined;
  let cursor = 0;
  let line = 0;
  while (cursor < text.length) {
    line++;
    const cells: string[] = [];
    for (;;) {
      let value = '';
      if (text[cursor] === '"') {
        cursor++;
        for (;;) {
          const quote = text.indexOf('"', cursor);
          if (quote === -1) throw new Error('Unclosed CSV quote in record ' + line);
          value += text.slice(cursor, quote);
          cursor = quote + 1;
          if (text[cursor] !== '"') break;
          value += '"';
          cursor++;
        }
        if (cursor < text.length && !',\r\n'.includes(text[cursor])) {
          throw new Error('Unexpected text after CSV quote in record ' + line);
        }
      } else {
        const start = cursor;
        while (cursor < text.length && !',\r\n'.includes(text[cursor])) {
          if (text[cursor] === '"') throw new Error('Unexpected CSV quote in record ' + line);
          cursor++;
        }
        value = text.slice(start, cursor);
      }
      cells.push(value);
      if (text[cursor] !== ',') break;
      cursor++;
    }
    if (text[cursor] === '\r') cursor++;
    if (text[cursor] === '\n') cursor++;
    if (!columns) {
      if (headers) {
        if (cells.some(name => !name.trim()) || new Set(cells).size !== cells.length) {
          throw new Error('CSV column names must be nonempty and unique');
        }
        columns = cells;
        continue;
      }
      columns = cells.map((_, i) => String(i + 1));
    }
    if (cells.length !== columns.length) throw new Error('Wrong column count in CSV record ' + line);
    rows.push(Object.fromEntries(columns.map((name, i) => [name, cells[i]])));
  }
  return {value: rows, columns};
}

/** Caller supplies authorized contents. Never read a path or expose file contents in diagnostics. */
export function readDataSource(contents: string, format: 'csv' | 'json', headers = true): JsonValue {
  return parseDataSource(contents, format, headers).value;
}

function parseDataSource(contents: string, format: 'csv' | 'json', headers: boolean): {value: JsonValue; columns?: string[]} {
  const text = contents.replace(/^\uFEFF/, '');
  if (format === 'csv') return csvRows(text, headers);
  if (format !== 'json') throw new Error('Unsupported data source format');
  try {
    return {value: JSON.parse(text, (_, value) => {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error();
      return value;
    })};
  } catch {
    throw new Error('Invalid JSON data source');
  }
}

/** Segment types distinguish a literal property (including dots) from an array index. */
export function selectDataValue(value: JsonValue, path: readonly (string | number)[],
  expected: ParameterType | 'collection' = 'json'): JsonValue {
  for (const key of path) {
    if (Array.isArray(value) && typeof key === 'number' && Number.isSafeInteger(key)
        && key >= 0 && key < value.length && Object.hasOwn(value, key)) {
      value = value[key];
    } else if (value !== null && typeof value === 'object' && !Array.isArray(value)
        && typeof key === 'string' && Object.hasOwn(value, key)) {
      value = value[key];
    } else {
      throw new Error('Missing field or index ' + JSON.stringify(key));
    }
  }
  if (expected === 'collection' ? !Array.isArray(value) : expected !== 'json' && typeof value !== expected) {
    throw new Error('Expected ' + expected);
  }
  return value;
}

/** The host resolves identities and authorizes reads. No grant or cache survives this call. */
export interface DataSelection {
  input: string;
  path: readonly (string | number)[];
  expected: ParameterType | 'collection';
  items?: readonly DataSelection[];
}

export interface FileRequirement extends DataSelection {
  identity: string;
  file: string;
  reader: {format:'json'} | {format:'csv';headers:boolean};
}

function validateSelection(value: JsonValue, selection: DataSelection, columns?: string[]): JsonValue {
  let selected: JsonValue;
  try {
    selected = selectDataValue(value, selection.path, selection.expected);
  } catch (error) {
    throw new Error(selection.input + ': ' + (error as Error).message);
  }
  if (selection.items?.length) {
    if (!Array.isArray(selected)) throw new Error(selection.input + ': expected a collection');
    for (const field of selection.items) {
      const column = field.path[0];
      if (columns && !selection.path.length && column !== undefined &&
          (typeof column !== 'string' || !columns.includes(column))) {
        throw new Error(field.input + ': missing CSV column ' + JSON.stringify(column));
      }
      for (const item of selected) validateSelection(item, field);
    }
  }
  return selected;
}

/** Both optional validation and mandatory Run preparation obtain a fresh snapshot.
 * Return in binding order only after all referenced values have passed validation. */
export async function prepareDataSources(requirements: readonly FileRequirement[],
  readAuthorized: (identity: string) => Promise<string>): Promise<JsonValue[]> {
  const files = new Map<string, string>();
  const parsed = new Map<string, ReturnType<typeof parseDataSource>>();
  const values: JsonValue[] = [];
  for (const requirement of requirements) {
    const {identity, file, reader, input} = requirement;
    if (!files.has(identity)) {
      try {
        files.set(identity, await readAuthorized(identity));
      } catch (cause) {
        throw new Error(file + ': ' + input + ': unable to read file', {cause});
      }
    }
    const headers = reader.format === 'csv' && reader.headers;
    const key = JSON.stringify([identity, reader.format, headers]);
    let source = parsed.get(key);
    if (!source) {
      try {
        source = parseDataSource(files.get(identity)!, reader.format, headers);
        parsed.set(key, source);
      } catch (error) {
        throw new Error(file + ': ' + input + ': ' + (error as Error).message);
      }
    }
    try {
      values.push(validateSelection(source.value, requirement, source.columns));
    } catch (error) {
      throw new Error(file + ': ' + (error as Error).message);
    }
  }
  return values;
}
