import { strict as assert } from 'assert';
import { ModuleManager } from '../src/module-manager.js';
import { Schema } from '@versionzero/configurator';

describe('ModuleManager - Dependency Injection', function() {
  let moduleManager;

  beforeEach(function() {
    moduleManager = new ModuleManager();
  });

  describe('Module Dependencies', function() {
    it('should inject module dependencies based on type field', async function() {
      class MyLogger {
        static moduleName = 'mylogger';
        log(message) { return message; }
      }

      class Service {
        static moduleInfo = {
          schema: new Schema('object')
            .property('logger', new Schema('mylogger').required()),
          isMain: true
        };

        init(config) {
          this.logger = config.logger;
        }
      }

      moduleManager.register(MyLogger);
      moduleManager.register(Service);

      await moduleManager.run({argv:[]});

      const service = moduleManager.getModuleInstance('service');
      const logger = moduleManager.getModuleInstance('mylogger');

      assert(service.logger);
      assert.strictEqual(service.logger, logger);
    });



    it('should track dependencies correctly', async function() {
      class A { static moduleName = 'a'; }
      class B {
        static moduleInfo = {
          schema: new Schema('object').property('a', new Schema('a'))
        };
        init(config) { this.a = config.a; }
      }
      class C {
        static moduleInfo = {
          schema: new Schema('object').property('b', new Schema('b')),
          isMain: true
        };
        init(config) { this.b = config.b; }
      }

      moduleManager.register(A);
      moduleManager.register(B);
      moduleManager.register(C);

      await moduleManager.run({argv:[]});

      const moduleC = moduleManager.getModule('c');
      //assert(moduleC.dependencies.has('b'));

      const moduleB = moduleManager.getModule('b');
      //assert(moduleB.dependencies.has('a'));

      const moduleA = moduleManager.getModule('a');

      const instances = [...moduleManager.getInstantiatedModules().map(m => m.instance)];
      assert.ok(instances.length >= 3);

      assert.ok(instances.indexOf(moduleA.instance) < instances.indexOf(moduleB.instance));
      assert.ok(instances.indexOf(moduleB.instance) < instances.indexOf(moduleC.instance));

    });
  });

  describe('Module Resolution', function() {
    it('should resolve module by name', function() {
      class TestModule {
        hello() { return 'world'; }
      }

      moduleManager.register(TestModule);
      const instance = moduleManager.getModuleInstance('test-module');

      assert(instance instanceof TestModule);
      assert.equal(instance.hello(), 'world');
    });

    it('should resolve module by class reference', function() {
      class TestModule {
        hello() { return 'world'; }
      }

      moduleManager.register(TestModule);
      const instance = moduleManager.getModuleInstance(TestModule);

      assert(instance instanceof TestModule);
    });

    it('should resolve module by instance', function() {
      class TestModule {}
      const original = new TestModule();

      moduleManager.registerInstance(original);
      const resolved = moduleManager.findInstanceModule(original);

      assert.strictEqual(resolved?.instance, original);
    });

    it('should return throw for unknown modules', function() {
      assert.throws(() => {
        moduleManager.getModuleInstance('non-existent');
      }, /Cannot resolve non-existent/);
    });
  });
});
