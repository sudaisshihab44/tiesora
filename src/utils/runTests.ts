import { runRelationshipTestSuite } from './relationshipEngine.test';
import { runFocusTreeTestSuite } from './focusTree.test';
import { runTreeViewportTestSuite } from './treeViewport.test';
import { runAssistantEngineTestSuite } from './assistantEngine.test';
import { runDbMapperTestSuite } from '../services/db/mappers.test';

interface SuiteResult {
  total: number;
  passed: number;
  failed: number;
  results: Array<{
    title: string;
    expected: string;
    actual: string;
    passed: boolean;
    notes?: string;
  }>;
}

function printSuite(label: string, suite: SuiteResult) {
  console.log(`\n--- ${label} ---`);
  suite.results.forEach((r, idx) => {
    const icon = r.passed ? '✅ PASS' : '❌ FAIL';
    console.log(
      `${icon} [${idx + 1}/${suite.total}] ${r.title} => Expected: "${r.expected}" | Actual: "${r.actual}"`,
    );
    if (r.notes) {
      console.log(`    Note: ${r.notes}`);
    }
  });
}

console.log('--- Tiesora Automated Test Suite ---');

const relationship = runRelationshipTestSuite();
printSuite('Relationship Engine', relationship);

const focus = runFocusTreeTestSuite();
printSuite('Focus Tree', focus);

const viewport = runTreeViewportTestSuite();
printSuite('Tree Viewport', viewport);

const assistant = runAssistantEngineTestSuite();
printSuite('Heritage Inquiries', assistant);

const mappers = runDbMapperTestSuite();
printSuite('Supabase Data Mappers', mappers);

const total = relationship.total + focus.total + viewport.total + assistant.total + mappers.total;
const passed = relationship.passed + focus.passed + viewport.passed + assistant.passed + mappers.passed;
const failed = relationship.failed + focus.failed + viewport.failed + assistant.failed + mappers.failed;

console.log('\n=========================================');
console.log(`Total: ${total} | Passed: ${passed} | Failed: ${failed}`);
console.log('=========================================');

if (failed > 0) {
  process.exit(1);
} else {
  console.log('All test suites verified successfully.');
}
