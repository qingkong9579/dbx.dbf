package main

import (
	"encoding/binary"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	dbx "github.com/dbx/dbf-studio/backend/dbxpluginsdk"
)

func TestHeaderOfCountsVFPFieldsCorrectly(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "VFP.DBF")
	// VFP header: 32-byte file header + 2 field descriptors + 0x0D terminator
	// + 263-byte backlink area. The old (headerLen-33)/32 formula reported 10.
	headerLen := 32 + 2*32 + 1 + 263
	recordLen := 11
	buf := make([]byte, headerLen+recordLen+1)
	buf[0] = 0x30
	binary.LittleEndian.PutUint32(buf[4:8], 1)
	binary.LittleEndian.PutUint16(buf[8:10], uint16(headerLen))
	binary.LittleEndian.PutUint16(buf[10:12], uint16(recordLen))
	buf[32+11] = 'C'
	buf[32+16] = 10
	buf[32+32+11] = 'N'
	buf[32+32+16] = 10
	buf[32+64] = 0x0D
	buf[len(buf)-1] = 0x1A
	if err := os.WriteFile(path, buf, 0o600); err != nil {
		t.Fatal(err)
	}
	info, err := headerOf(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Fields != 2 {
		t.Fatalf("Fields = %d, want 2", info.Fields)
	}
	if info.Records != 1 {
		t.Fatalf("Records = %d, want 1", info.Records)
	}
}

func TestResolveAllowsMemoCompanionForSingleFile(t *testing.T) {
	dir := t.TempDir()
	dbfPath := filepath.Join(dir, "TABLE.DBF")
	memoPath := filepath.Join(dir, "TABLE.DBT")
	for _, path := range []string{dbfPath, memoPath} {
		if err := os.WriteFile(path, []byte{0x03}, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	p := &plugin{conns: map[string]config{}, writes: map[string]*writeSession{}}
	cfg := config{Source: "file", File: dbfPath, Encoding: "auto", AllowWrite: true}
	if got, err := p.resolve(cfg, "TABLE.DBT"); err != nil || got != memoPath {
		t.Fatalf("resolve memo = %q, %v; want %q", got, err, memoPath)
	}
	if _, err := p.resolve(cfg, "OTHER.DBF"); err == nil {
		t.Fatal("resolve should reject another table")
	}
}

func TestDbfInfoReturnsParsedTable(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "SAMPLE.DBF")
	headerLen := 32 + 32 + 1
	recordLen := 1 + 4
	buf := make([]byte, headerLen+recordLen+1)
	buf[0] = 0x03
	binary.LittleEndian.PutUint32(buf[4:8], 1)
	binary.LittleEndian.PutUint16(buf[8:10], uint16(headerLen))
	binary.LittleEndian.PutUint16(buf[10:12], uint16(recordLen))
	buf[32+11] = 'C'
	buf[32+16] = 4
	buf[headerLen-1] = 0x0D
	buf[headerLen] = 0x20
	copy(buf[headerLen+1:], []byte("TEST"))
	buf[len(buf)-1] = 0x1A
	if err := os.WriteFile(path, buf, 0o600); err != nil {
		t.Fatal(err)
	}

	p := &plugin{
		conns:  map[string]config{"c1": {Source: "file", File: path, Encoding: "auto", AllowWrite: true}},
		writes: map[string]*writeSession{},
	}
	result, pluginErr := p.Handle(dbx.RequestContext{}, "dbf/info", json.RawMessage(`{"connectionId":"c1"}`), nil)
	if pluginErr != nil {
		t.Fatal(pluginErr.Message)
	}
	info, ok := result.(map[string]any)
	if !ok {
		t.Fatalf("unexpected result type %T", result)
	}
	tables, ok := info["tables"].([]tableInfo)
	if !ok || len(tables) != 1 {
		t.Fatalf("tables = %#v", info["tables"])
	}
	if tables[0].Name != "SAMPLE.DBF" || tables[0].Fields != 1 || tables[0].Records != 1 {
		t.Fatalf("unexpected table info: %#v", tables[0])
	}
}
