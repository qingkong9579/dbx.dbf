/* Run with: node --test tests/ */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

require(path.join(__dirname, "..", "ui", "js", "gbk-table.js"));
const DBF = require(path.join(__dirname, "..", "ui", "js", "dbf-core.js"));

function bytesToText(bytes) {
  return Buffer.from(bytes).toString("utf8");
}

test("GBK encode/decode roundtrip", () => {
  for (const text of ["中文测试", "上海证券交易所", "A中B"]) {
    assert.equal(new TextDecoder("gbk").decode(DBF.encodeText(text, "gbk")), text);
  }
  assert.equal(DBF.canEncode("gbk"), true);
  assert.equal(DBF.canEncode("utf-8"), true);
  assert.equal(DBF.canEncode("cp950"), false);
});

test("CP874/TIS-620 encode/decode roundtrip", () => {
  assert.deepEqual(Array.from(DBF.encodeText("กข€", "cp874")), [0xa1, 0xa2, 0x80]);
  assert.equal(DBF.decodeBytes(Uint8Array.from([0xa1, 0xa2, 0x80]), "cp874"), "กข€");
  assert.equal(DBF.decodeBytes(Uint8Array.from([0xa1]), "tis-620"), "ก");
  assert.equal(DBF.normEncoding("windows-874"), "cp874");
  assert.equal(DBF.normEncoding("tis-620"), "cp874");
  assert.equal(DBF.canEncode("cp874"), true);
  assert.equal(DBF.encodingLdid("tis-620"), 0x7c);
});

test("buildDbf roundtrips character, numeric, date and logical fields", () => {
  const fields = [
    { name: "NAME", type: "C", length: 10 },
    { name: "AMT", type: "N", length: 8, decimals: 2 },
    { name: "DAY", type: "D", length: 8 },
    { name: "FLAG", type: "L", length: 1 },
  ];
  const rows = [["中文", "12.34", "20260102", "T"], ["", "0", "19991231", "F"]];
  const out = DBF.buildDbf({ fields, rows, encoding: "gbk" });
  const header = DBF.parseHeader(out.bytes);
  assert.equal(header.recordCount, 2);
  assert.equal(header.layoutValid, true);
  const at = header.headerLength;
  assert.equal(DBF.rawToDisplay(header.fields[0], out.bytes.subarray(at + 1, at + 11), "gbk"), "中文");
  assert.equal(DBF.rawToDisplay(header.fields[1], out.bytes.subarray(at + 11, at + 19), "gbk"), "12.34");
  assert.equal(DBF.rawToDisplay(header.fields[2], out.bytes.subarray(at + 19, at + 27), "gbk"), "2026-01-02");
  assert.equal(DBF.rawToDisplay(header.fields[3], out.bytes.subarray(at + 27, at + 28), "gbk"), "T");
});

test("VFP DateTime, Currency and Double fields encode and decode", () => {
  const fields = [
    { name: "DT", type: "T", length: 8 },
    { name: "MONEY", type: "Y", length: 8 },
    { name: "RATE", type: "B", length: 8 },
  ];
  const out = DBF.buildDbf({
    fields,
    rows: [["2026-01-02 03:04:05", "123.4567", "1.5"]],
    encoding: "gbk",
  });
  const h = DBF.parseHeader(out.bytes);
  const at = h.headerLength + 1;
  assert.equal(DBF.rawToDisplay(h.fields[0], out.bytes.subarray(at, at + 8), "gbk"), "2026-01-02 03:04:05");
  assert.equal(DBF.rawToDisplay(h.fields[1], out.bytes.subarray(at + 8, at + 16), "gbk"), "123.4567");
  assert.equal(DBF.rawToDisplay(h.fields[2], out.bytes.subarray(at + 16, at + 24), "gbk"), "1.5");
});

test("memo pointers use binary form for 4-byte VFP fields", () => {
  assert.equal(DBF.memoPointer({ length: 4 }, new Uint8Array([2, 0, 0, 0])), 2);
  assert.equal(DBF.memoPointer({ length: 10 }, new TextEncoder().encode("        12")), 12);
});

test("buildDbf honors deleted flags positionally", () => {
  const fields = [{ name: "ID", type: "C", length: 4 }];
  const out = DBF.buildDbf({
    fields,
    rows: [["a"], ["a"], ["b"]],
    deleted: [false, true, false],
    encoding: "ascii",
  });
  const h = DBF.parseHeader(out.bytes);
  assert.equal(out.bytes[h.headerLength], 0x20);
  assert.equal(out.bytes[h.headerLength + h.recordLength], 0x2a);
  assert.equal(out.bytes[h.headerLength + h.recordLength * 2], 0x20);
});

test("CSV export skips deleted rows unless requested", () => {
  const table = {
    fields: [{ name: "A", kind: "text" }],
    rows: [{ v: ["one"], del: false }, { v: ["gone"], del: true }],
    value: (r, i) => r.v[i],
    deleted: (r) => r.del,
  };
  assert.equal(bytesToText(DBF.toCsv(table)).trim(), "A\r\none");
  assert.equal(bytesToText(DBF.toCsv(table, { includeDeleted: true })).trim(), "A\r\none\r\ngone");
  assert.match(bytesToText(DBF.toMarkdown(table)), /one/);
  assert.doesNotMatch(bytesToText(DBF.toMarkdown(table)), /gone/);
  assert.doesNotMatch(bytesToText(DBF.toHtml(table)), /gone/);
  assert.doesNotMatch(bytesToText(DBF.toSpreadsheetXml(table)), /gone/);
});

test("CSV export maps visible fields back to their original indexes", () => {
  const fields = [
    { name: "A", kind: "text", index: 0 },
    { name: "B", kind: "text", index: 2 },
  ];
  const table = {
    fields,
    rows: [{ v: ["a", "hidden", "b"], del: false }],
    value: (r, i) => r.v[fields[i].index],
    deleted: (r) => r.del,
  };
  assert.equal(bytesToText(DBF.toCsv(table)).trim(), "A,B\r\na,b");
});

test("parseCsv handles quotes, embedded newlines and CR-only files", () => {
  const parsed = DBF.parseCsv('A,B\r"x,1","line\r\n2"\r');
  assert.deepEqual(parsed.header, ["A", "B"]);
  assert.deepEqual(parsed.rows, [["x,1", "line\r\n2"]]);
});

test("validateTable reports rowIndex for click-to-locate", () => {
  const table = {
    fields: [{ name: "N", type: "N", kind: "number", length: 4, decimals: 0 }],
    rows: [{ v: ["1"] }, { v: ["oops"] }],
    value: (r, i) => r.v[i],
    deleted: () => false,
  };
  const result = DBF.validateTable(table);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].rowIndex, 1);
  assert.equal(result.issues[0].fieldIndex, 0);
});

test("buildDbf rejects impossible header/record sizes", () => {
  const tooMany = Array.from({ length: 2100 }, (_, i) => ({ name: "F" + i, type: "C", length: 1 }));
  assert.throws(() => DBF.buildDbf({ fields: tooMany, rows: [] }), /Too many fields/);
});
