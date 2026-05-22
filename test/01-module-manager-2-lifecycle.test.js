import { strict as assert } from 'assert';
import { ModuleManager } from '../src/module-manager.js';
import { Schema } from '@versionzero/configurator';

describe('ModuleManager - Lifecycle Methods', function() {
  let moduleManager;

  beforeEach(function() {
    moduleManager = new ModuleManager();
  });

  describe('Module Lifecycle', function() {
    it('should call lifecycle methods in the correct order', async function() {
      const events = [];

      class LifecycleModule {
        static moduleName = 'lifecycle-test';
        static moduleIsMain = true;

        async init(config) {
          events.push('init');
        }

        async start() {
          events.push('start');
        }

        async main() {
          events.push('main');
        }

        async stop() {
          events.push('stop');
        }

        async terminate() {
          events.push('terminate');
        }
      }

      moduleManager.register(LifecycleModule);
      await moduleManager.run({argv: [], env: []});

      assert.deepEqual(events, ['init', 'start', 'main', 'stop', 'terminate']);
    });

    it('should call init with the module configuration', async function() {
      let initConfig;

      class ConfigModule {
        static moduleInfo = {
          name: 'config-module',
          schema: new Schema('object')
            .property('apiKey', new Schema('string').default('default-key'))
            .property('timeout', new Schema('number').default(1000)),
          isMain: true
        };

        async init(config) {
          initConfig = config;
        }
      }

      moduleManager.register(ConfigModule);
      await moduleManager.run({argv: []});

      assert.equal(initConfig.apiKey, 'default-key');
      assert.equal(initConfig.timeout, 1000);
    });

    it('should use overridden configuration values', async function() {
      let initConfig;

      class ConfigModule {
        static moduleInfo = {
          schema: new Schema('object')
            .property('apiKey', new Schema('string').default('default-key'))
            .property('timeout', new Schema('number').default(1000)),
          isMain: true
        };

        async init(config) {
          initConfig = config;
        }
      }

      moduleManager.register(ConfigModule);
      await moduleManager.run({
        argv: [],
        overrides: {
          configModule: {
            apiKey: 'custom-key',
            timeout: 2000
          }
        }
      });

      assert.equal(initConfig.apiKey, 'custom-key');
      assert.equal(initConfig.timeout, 2000);
    });

    it('should inject configuration properties when inject is true', async function() {
      class InjectModule {
        static moduleInfo = {
          schema: new Schema('object')
            .property('apiKey', new Schema('string').default('default-key'))
            .property('timeout', new Schema('number').default(1000)),
          inject: true,
          isMain: true
        };

        async init(config) {
          // Config should be injected directly into the instance
        }
      }

      moduleManager.register(InjectModule);
      await moduleManager.run({argv: []});

      const instance = moduleManager.getModuleInstance('inject-module');
      assert.equal(instance.apiKey, 'default-key');
      assert.equal(instance.timeout, 1000);
    });
  });
});
