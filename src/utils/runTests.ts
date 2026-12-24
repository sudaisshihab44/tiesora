import { runRelationshipTestSuite } from './relationshipEngine.test';
import { runFocusTreeTestSuite } from './focusTree.test';
import { runTreeViewportTestSuite } from './treeViewport.test';
import { runTreeLayoutTestSuite } from './treeLayout.test';
import { runAssistantEngineTestSuite } from './assistantEngine.test';
import { runDbMapperTestSuite } from '../services/db/mappers.test';
import { runGenerationsTestSuite } from './generations.test';
import { runRelationshipLinksTestSuite } from './relationshipLinks.test';
import { runBirthdayTests } from '../components/common/birthdays.test';
import { runImportDuplicatesTestSuite } from '../services/importDuplicates.test';
import { runRememberMeTests } from '../services/rememberMe.test';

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

const treeLayout = runTreeLayoutTestSuite();
printSuite('Tree Layout', treeLayout);

const assistant = runAssistantEngineTestSuite();
printSuite('Heritage Inquiries', assistant);

const mappers = runDbMapperTestSuite();
printSuite('Supabase Data Mappers', mappers);

const generations = runGenerationsTestSuite();
printSuite('Effective Generations', generations);

const links = runRelationshipLinksTestSuite();
printSuite('Relationship Links and Member Search', links);

const duplicates = runImportDuplicatesTestSuite();
printSuite('Import Duplicates', duplicates);

// Uses assert, so a failure throws and ends the run with a non-zero exit code.
runBirthdayTests();
console.log('\n--- Upcoming Birthdays ---\n✅ PASS');
runRememberMeTests();
console.log('\n--- Remember Me ---\n✅ PASS');

const total = 2 + duplicates.total + links.total + generations.total + relationship.total + focus.total + viewport.total + treeLayout.total + assistant.total + mappers.total;
const passed = 2 + duplicates.passed + links.passed + generations.passed + relationship.passed + focus.passed + viewport.passed + treeLayout.passed + assistant.passed + mappers.passed;
const failed = duplicates.failed + links.failed + generations.failed + relationship.failed + focus.failed + viewport.failed + treeLayout.failed + assistant.failed + mappers.failed;

console.log('\n=========================================');
console.log(`Total: ${total} | Passed: ${passed} | Failed: ${failed}`);
console.log('=========================================');

if (failed > 0) {
  process.exit(1);
} else {
  console.log('All test suites verified successfully.');
}
