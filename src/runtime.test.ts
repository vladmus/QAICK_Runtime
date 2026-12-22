import {scenario} from '@qaick/contract/fixtures/scenario.mjs';
import { describe, expect, it } from 'vitest';
import type { ActionExecutor } from '@qaick/executor';
import { createRuntime } from './runtime.js';
import packageJson from '../package.json' with { type: 'json' };

describe('QAick Runtime composition', () => {
  it('reports the stable host-neutral Runtime capabilities', () => {
    const runtime = createRuntime();

    expect(runtime.info?.()).toEqual({
      name: '@qaick/runtime',
      version: packageJson.version,
      capabilities: ['execution', 'controls', 'events', 'results', 'retries', 'run-from-here', 'action-executors'],
    });
  });

  it('composes Executor and routes execution through the public runtime API', async () => {
    const action: ActionExecutor = {
      supports: name => name === 'runtime.echo',
      execute: async context => ({ outputs: { echoed: context.inputs.value } }),
    };
    const runtime = createRuntime({ actionExecutors: [action] });
    const executionPackage = scenario({ kind: 'flow' as const, id: 'flow', name: 'Runtime Flow' },[{ structuralAddress: {scope:'flow' as const,segments:[{kind:'step' as const,position:1}]}, id: 'echo', name: 'Echo', action: 'runtime.echo', staticInputs: { value: 'hello' }, output: { echoed: 'value' } }],{packageId:'runtime-composition',requiredInputs:[]});

    const run = await runtime.execute({ requestId: 'runtime-composition', executionPackage, inputs: {} });
    const result = await run.result;

    expect(result.state).toBe('completed');
    expect(result.steps[0]?.outputs).toEqual({ echoed: 'hello' });
  });

  it('preserves caller runtime values without adding hidden session state', async () => {
    let runtimeValues: Record<string, unknown> | undefined;
    const runtime = createRuntime({ actionExecutors: [{
      supports: name => name === 'runtime.execution-key',
      execute: context => { expect(Object.hasOwn(context, 'environment')).toBe(false); runtimeValues = context.runtimeValues; return { outputs: { ok: true } }; },
    }] });
    const run = await runtime.execute({
      requestId: 'runtime-execution-key',
      executionPackage: scenario({ kind: 'flow', id: 'flow', name: 'Execution Key' },[{ structuralAddress: {scope:'flow' as const,segments:[{kind:'step' as const,position:1}]}, id: 'key', name: 'Execution Key', action: 'runtime.execution-key', output: {} }],{packageId:'runtime-execution-key',requiredInputs:[]}),
      inputs: {}, runtimeValues: { environment: 'test' },
    });
    const result = await run.result;
    expect(Object.hasOwn(result, 'environment')).toBe(false);
    expect(runtimeValues).toEqual({ environment: 'test' });
  });

  it('routes controls and events without exposing a host transport', async () => {
    const action: ActionExecutor = {
      supports: name => name === 'runtime.controlled',
      execute: async () => ({ outputs: { ok: true } }),
    };
    const runtime = createRuntime({ actionExecutors: [action] });
    const executionPackage = scenario({ kind: 'flow' as const, id: 'flow', name: 'Runtime Flow' },[{ structuralAddress: {scope:'flow' as const,segments:[{kind:'step' as const,position:1}]}, id: 'controlled', name: 'Controlled', action: 'runtime.controlled', output: { ok: true } }],{packageId:'runtime-controls',requiredInputs:[]});
    const run = await runtime.execute({ requestId: 'runtime-controls', executionPackage, inputs: {} });
    const events = [];
    for await (const event of runtime.events('runtime-controls')) events.push(event);
    await run.result;

    expect(events.at(-1)?.type).toBe('run_finished');
    expect(runtime.controlState('runtime-controls')).toBe('completed');
  });

  it('returns a stable terminal failure for an unsupported action', async () => {
    const runtime = createRuntime();
    const executionPackage = scenario({ kind: 'flow' as const, id: 'flow', name: 'Runtime Flow' },[{ structuralAddress: {scope:'flow' as const,segments:[{kind:'step' as const,position:1}]}, id: 'missing', name: 'Missing', action: 'missing.action', output: {} }],{packageId:'runtime-unsupported-action',requiredInputs:[]});

    const run = await runtime.execute({ requestId: 'runtime-unsupported-action', executionPackage, inputs: {} });
    const first = await run.result;
    const second = await runtime.result('runtime-unsupported-action');

    expect(first.state).toBe('failed');
    expect(first.issues?.[0].code).toBe('UNSUPPORTED_SCOPE_CAPABILITY');
    expect(second).toEqual(first);
  });
});
