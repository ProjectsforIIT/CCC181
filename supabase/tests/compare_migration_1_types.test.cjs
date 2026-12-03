const assert = require('node:assert/strict')
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const ts = require('typescript')
const { compareGeneratedTypes } = require('./compare_migration_1_types.cjs')

const hosted = readFileSync(join(__dirname, '../../src/types/database.ts'), 'utf8')
// Database declaration reproduced with the CLI 3.5.0 generator and its passthrough formatter.
const local = `export type Database = {
  "public": {
          Tables: {
            "profiles": {
                  Row: {
                    "active": boolean,"created_at": string,"display_name": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"display_name": string,"id": string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"display_name"?: string,"id"?: string
                  }
                  Relationships: [
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            [_ in never]: never
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}`

function compare(source, callback, reference = hosted) {
  const directory = mkdtempSync(join(tmpdir(), 'jh-type-compare-'))
  try {
    const result = compareGeneratedTypes(ts, source, reference, directory)
    assert.deepEqual(JSON.parse(readFileSync(join(directory, 'generated-types.json'), 'utf8')), result)
    const output = join(directory, 'database.local.ts')
    callback(result, existsSync(output) ? readFileSync(output, 'utf8') : undefined)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

test('accepts CLI 3.5.0 quoted keys, indentation and commas', () => {
  compare(local, (result, output) => {
    assert.deepEqual(result, { status: 'match', generated_public_types_retained: true })
    assert.match(output, /public: \{/)
    assert.match(output, /active\?: boolean/)
  }, hosted.replace('"17.1"', '"18.0"'))
})

test('rejects unexpected and duplicate schemas, retaining only a unique public declaration', () => {
  const extraSchema = local.replace('"public":', '"auth": { privateValue: string }; "public":')
  compare(extraSchema, (result, output) => {
    assert.equal(result.status, 'local_schema_scope_mismatch')
    assert.match(output, /profiles:/)
    assert.doesNotMatch(output, /auth:|privateValue/)
  })
  compare(local.replace('"public":', '"public": {}; "public":'), (result, output) => {
    assert.equal(result.status, 'local_schema_scope_mismatch')
    assert.equal(output, undefined)
  })
})

test('rejects a real public type change while retaining sanitized output', () => {
  compare(local.replace('"active": boolean', '/* raw diagnostic */ "active": string'), (result, output) => {
    assert.equal(result.status, 'public_type_mismatch')
    assert.match(output, /active: string/)
    assert.doesNotMatch(output, /raw diagnostic/)
  })
})

test('does not publish malformed generated source or misclassified metadata', () => {
  compare('credential-like-output\n' + local, (result, output) => {
    assert.equal(result.status, 'local_parse_error')
    assert.equal(output, undefined)
  })
  const badMetadata = local.replace('"public":', '__InternalSupabase: { privateValue: string }; "public":')
  compare(badMetadata, (result, output) => {
    assert.equal(result.status, 'local_schema_scope_mismatch')
    assert.doesNotMatch(output, /privateValue/)
  })
})
