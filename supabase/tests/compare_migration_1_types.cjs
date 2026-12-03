const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

function propertyKey(ts, member) {
  if (!ts.isPropertySignature(member) || member.questionToken || member.modifiers?.length) return undefined
  if (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) return member.name.text
  return undefined
}

function isGeneratorMetadata(ts, member) {
  if (!member.type || !ts.isTypeLiteralNode(member.type) || member.type.members.length !== 1) return false
  const version = member.type.members[0]
  return propertyKey(ts, version) === 'PostgrestVersion' && version.type &&
    ts.isLiteralTypeNode(version.type) && ts.isStringLiteral(version.type.literal)
}

function generatedSchema(ts, source) {
  const file = ts.createSourceFile('database.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const onlyGeneratorStatements = file.statements.every(statement => ts.isTypeAliasDeclaration(statement) ||
    (ts.isVariableStatement(statement) && statement.declarationList.declarations.length === 1 &&
      ts.isIdentifier(statement.declarationList.declarations[0].name) &&
      statement.declarationList.declarations[0].name.text === 'Constants'))
  const declarations = file.statements.filter(statement =>
    ts.isTypeAliasDeclaration(statement) && statement.name.text === 'Database')
  if (file.parseDiagnostics.length || !onlyGeneratorStatements ||
      declarations.length !== 1 || declarations[0].typeParameters ||
      !declarations[0].modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword) ||
      !ts.isTypeLiteralNode(declarations[0].type)) {
    return {}
  }

  const { members } = declarations[0].type
  const keys = members.map(member => propertyKey(ts, member))
  const publicMembers = members.filter((member, index) => keys[index] === 'public' && member.type &&
    ts.isTypeLiteralNode(member.type))
  if (publicMembers.length !== 1) return { publicOnly: false }

  const metadataIndex = keys.indexOf('__InternalSupabase')
  const publicOnly = keys.length === 1 ||
    (keys.length === 2 && metadataIndex !== -1 && isGeneratorMetadata(ts, members[metadataIndex]))
  const declaration = ts.factory.createTypeAliasDeclaration(
    [ts.factory.createModifier(ts.SyntaxKind.ExportKeyword)], 'Database', undefined,
    ts.factory.createTypeLiteralNode([ts.factory.createPropertySignature(
      undefined, 'public', undefined, publicMembers[0].type,
    )]),
  )
  const transformed = ts.transform(declaration, [context => root => {
    function visit(node) {
      if (ts.isPropertySignature(node) && ts.isStringLiteral(node.name) &&
          ts.isIdentifierText(node.name.text, ts.ScriptTarget.Latest)) {
        return ts.factory.updatePropertySignature(
          node, node.modifiers, ts.factory.createIdentifier(node.name.text), node.questionToken,
          node.type && ts.visitNode(node.type, visit),
        )
      }
      if (ts.isStringLiteral(node)) return ts.factory.createStringLiteral(node.text)
      return ts.visitEachChild(node, visit, context)
    }
    return ts.visitNode(root, visit)
  }])
  try {
    return {
      publicOnly,
      output: ts.createPrinter({ removeComments: true }).printNode(
        ts.EmitHint.Unspecified, transformed.transformed[0], file,
      ),
    }
  } finally {
    transformed.dispose()
  }
}

function compareGeneratedTypes(ts, local, hosted, evidenceDirectory) {
  const generated = generatedSchema(ts, local)
  const retained = generatedSchema(ts, hosted)
  if (generated.output) {
    // Retain only the parsed public declaration, including on a comparison failure.
    writeFileSync(join(evidenceDirectory, 'database.local.ts'), generated.output + '\n')
  }
  let status
  if (generated.publicOnly === undefined) status = 'local_parse_error'
  else if (!generated.publicOnly) status = 'local_schema_scope_mismatch'
  else if (!retained.publicOnly) status = 'hosted_schema_invalid'
  else if (generated.output !== retained.output) status = 'public_type_mismatch'
  else status = 'match'
  const result = { status, generated_public_types_retained: Boolean(generated.output) }
  writeFileSync(join(evidenceDirectory, 'generated-types.json'), JSON.stringify(result, null, 2) + '\n')
  return result
}

if (require.main === module) {
  const [compiler, local, hosted, evidence] = process.argv.slice(2)
  const result = compareGeneratedTypes(
    require(compiler), readFileSync(local, 'utf8'), readFileSync(hosted, 'utf8'), evidence,
  )
  process.stdout.write(JSON.stringify(result))
}

module.exports = { compareGeneratedTypes }
