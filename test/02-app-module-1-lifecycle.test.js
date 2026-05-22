import { describe, it, beforeEach, afterEach } from 'mocha';
import { strict as assert } from 'node:assert';
import { AppModule } from '../src/app-module.js';
import { ModuleManager } from '../src/module-manager.js';
import { EventEmitter } from 'node:events';
import { Schema } from '@versionzero/configurator';

describe('AppModule Lifecycle', () => {
  let processExit;
  let processOn;
  let processRemoveListener;
  let signalHandlers;
  let manager;
  let testEvents;
  
  class TestApp extends AppModule {
    static moduleInfo = {
      name: 'test-app',
      schema: new Schema()
        .property('configValue', new Schema('string').default('initial')),
      isMain: true,
      reload: true
    }
    
    configValue = 'initial';
    initCalled = false;
    startCalled = false;
    mainCalled = false;
    stopCalled = false;
    terminateCalled = false;
    
    constructor() {
      super();
      testEvents.emit('constructed');
    }
    
    async init(config) {
//      console.log('init')
      this.initCalled = true;
      this.configValue = config.configValue;
      testEvents.emit('init', config);
    }
    
    async start() {
//      console.log('start')
      this.startCalled = true;
      testEvents.emit('start');
      await super.start();
    }
    
    async main() {
//      console.log('main')
      this.mainCalled = true;
      testEvents.emit('main');
      return super.main();
    }
    
    async stop() {
//      console.log('stop')
      this.stopCalled = true;
      testEvents.emit('stop');
      await super.stop();
    }
    
    async terminate(code, error) {
//      console.log('terminate')
      this.terminateCalled = true;
      testEvents.emit('terminate', code, error);
      await super.terminate(code, error);
    }
  }
  
  beforeEach(() => {
    testEvents = new EventEmitter();
    processExit = process.exit;
    processOn = process.on;
    processRemoveListener = process.removeListener;
    signalHandlers = new Map();
    
    // Mock process.exit
    process.exit = (code) => {
      testEvents.emit('process-exit', code);
    };
    
    // Mock signal handlers
    process.on = (event, handler) => {
      signalHandlers.set(event, handler);
      return processOn.call(process, event, () => {});
    };
    
    // Mock removeListener to actually remove our handlers
    process.removeListener = (event, handler) => {
      signalHandlers.delete(event);
      return processRemoveListener.call(process, event, handler);
    };
    
    manager = new ModuleManager();
    manager.register(TestApp);
  });
  
  afterEach(() => {
    process.exit = processExit;
    process.on = processOn;
    process.removeListener = processRemoveListener;
    
    // Clean up any remaining signal handlers
    for (const [event, handler] of signalHandlers.entries()) {
      process.removeListener(event, handler);
    }
    signalHandlers.clear();
  });

  async function waitForAppStart() {
    return new Promise(resolve => {
      testEvents.once('main', resolve);
    });
  }
  
  it('should handle normal lifecycle', async () => {
    const events = [];
    testEvents.on('constructed', () => events.push('constructed'));
    testEvents.on('init', () => events.push('init'));
    testEvents.on('start', () => events.push('start'));
    testEvents.on('main', () => events.push('main'));
    testEvents.on('stop', () => events.push('stop'));
    testEvents.on('terminate', () => events.push('terminate'));
    
    const runPromise = manager.run({ argv: [] });
    await waitForAppStart();
    
    manager.done();
    await runPromise;
    
    assert.deepEqual(events, ['constructed', 'init', 'start', 'main', 'stop', 'terminate']);
  });
  
  it('should handle SIGINT', async () => {
    let exitCode;
    testEvents.on('process-exit', (code) => { exitCode = code; });
    
    const runPromise = manager.run({ argv: [] });
    await waitForAppStart();
    
    // Simulate SIGINT
    const handler = signalHandlers.get('SIGINT');
    handler('SIGINT');
    
    await runPromise;
    assert.equal(exitCode, 0);
  });
  
  it('should handle SIGHUP and reload configuration', async () => {
    const configs = [];
    testEvents.on('init', (config) => configs.push(config));

    const context = {
      argv: []
    }

    const runPromise = manager.run(context);
    await waitForAppStart();

    context.overrides = { testApp: { configValue: 'reloaded' }}

    const initPromise = new Promise(resolve => testEvents.once('init', resolve));
    // Simulate SIGHUP
    const handler = signalHandlers.get('SIGHUP');
    await handler('SIGHUP');
    
    // Wait for reload to complete
    await initPromise;
    
    // Verify both configs were seen
    assert.equal(configs.length, 2);
    assert.equal(configs[0].configValue, 'initial');
    assert.equal(configs[1].configValue, 'reloaded');
    
    manager.done();
    await runPromise;
  });
  
  it('should handle uncaught exceptions', async () => {
    let exitCode;
    const events = [];
    testEvents.on('process-exit', (code) => { exitCode = code; });

    testEvents.on('stop', () => events.push('stop'));
    testEvents.on('terminate', () => events.push('terminate'));

    const runPromise = manager.run({ argv: [] });
    await waitForAppStart();
    
    // Simulate uncaught exception
    const handler = signalHandlers.get('uncaughtException');
    handler(new Error('test error'));

    await assert.rejects(runPromise);
    assert.equal(exitCode, 1);

    assert.deepEqual(events, ['stop', 'terminate']);

  });
});