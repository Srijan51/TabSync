import { randomUUID } from 'node:crypto';
import { getGeniffyWriteClient, isMemoryConfigured } from '@/memory/client';
import {
  briefingForCustomer,
  forgetCustomerSpace,
} from '@/memory/operations';
import { buildCustomerSpaceId } from '@/memory/spaces';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function main(): Promise<void> {
  console.log('Running automated Geniffy memory lifecycle test...');
  assert(
    isMemoryConfigured(),
    'GENIFFY_API_KEY must be set in .env.local or .env to run test:memory.',
  );

  const testShopId = 'lifecycle';
  const testCustomerId = randomUUID();
  const spaceId = buildCustomerSpaceId(testShopId, testCustomerId);
  const spaceClient = getGeniffyWriteClient().space(spaceId);

  try {
    console.log(`1. Writing memory to isolated space: ${spaceId}`);
    const source = await spaceClient.memories.add({
      title: 'Lifecycle test order habit',
      text: 'Ramesh Mondal usually orders 5 kg Miniket rice and 1 L Fortune mustard oil every Saturday, and pays via UPI on the 5th.',
      timezone: '+05:30',
    });
    assert(Boolean(source.id), 'Geniffy memories.add did not return a source ID.');
    console.log(`   Added source id=${source.id} (status=${source.status})`);

    console.log('2. Waiting for Geniffy async learning...');
    const learnedSource = await spaceClient.sources.wait(source.id, {
      timeoutMs: 45_000,
      intervalMs: 1_500,
    });
    assert(
      learnedSource.status === 'learned',
      `Expected learned status, got ${learnedSource.status}: ${learnedSource.error ?? ''}`,
    );
    console.log(`   Source learned (facts=${learnedSource.facts ?? 'n/a'})`);

    console.log('3. Querying briefing(cue) for order recall...');
    const briefing = await briefingForCustomer(
      spaceId,
      'same as last Saturday, plus 2 kg atta',
    );
    assert(briefing.ok && !briefing.offline, 'briefingForCustomer failed.');
    assert(briefing.hasMemory, 'Expected briefing.hasMemory === true.');
    assert(
      /miniket|rice|mustard|oil|ramesh/i.test(briefing.rawText),
      `Recalled briefing did not mention expected items: ${briefing.rawText}`,
    );
    console.log('   Briefing recalled customer habit accurately.');

    console.log('4. Erasing isolated customer space (forgetSpace)...');
    const forgotten = await forgetCustomerSpace(spaceId);
    assert(forgotten.ok, `forgetCustomerSpace failed: ${forgotten.errorMessage ?? ''}`);

    const afterForget = await briefingForCustomer(
      spaceId,
      'same as last Saturday',
    );
    assert(
      afterForget.ok && !afterForget.hasMemory,
      `Expected memory to be empty after forgetSpace, got: ${afterForget.rawText}`,
    );
    console.log('   Verified space erased cleanly.');
    console.log('\nPASS: Geniffy memory lifecycle (write -> wait/learn -> briefing -> erase) succeeded.');
  } finally {
    await forgetCustomerSpace(spaceId).catch(() => undefined);
  }
}

main().catch((err) => {
  console.error('FAIL:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
