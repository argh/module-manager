import { strict as assert } from 'assert';
import { ModuleManager } from '../src/module-manager.js';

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
          configurables: [
            { field: 'logger', type: 'mylogger', required: true }
          ],
          isMain: true
        };

        init(config) {
          this.logger = config.logger;
        }
      }

      moduleManager.register(MyLogger);
      moduleManager.register(Service);

      await moduleManager.run({argv:[]});

      const service = moduleManager.resolve('service');
      const logger = moduleManager.resolve('mylogger');

      assert(service.logger);
      assert.strictEqual(service.logger, logger);
    });



    it('should track dependencies correctly', async function() {
      class A { static moduleName = 'a'; }
      class B {
        static moduleInfo = {
          configurables: [{ field: 'a', type: 'a' }]
        };
        init(config) { this.a = config.a; }
      }
      class C {
        static moduleInfo = {
          configurables: [{ field: 'b', type: 'b' }],
          isMain: true
        };
        init(config) { this.b = config.b; }
      }

      moduleManager.register(A);
      moduleManager.register(B);
      moduleManager.register(C);

      await moduleManager.run({argv:[]});

      const moduleC = moduleManager._modules.get('c');
      //assert(moduleC.dependencies.has('b'));

      const moduleB = moduleManager._modules.get('b');
      //assert(moduleB.dependencies.has('a'));

      const moduleA = moduleManager._modules.get('a');

      const instances = [...moduleManager.instances.values()];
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
      const instance = moduleManager.resolve('test-module');

      assert(instance instanceof TestModule);
      assert.equal(instance.hello(), 'world');
    });

    it('should resolve module by class reference', function() {
      class TestModule {
        hello() { return 'world'; }
      }

      moduleManager.register(TestModule);
      const instance = moduleManager.resolve(TestModule);

      assert(instance instanceof TestModule);
    });

    it('should resolve module by instance', function() {
      class TestModule {}
      const original = new TestModule();

      moduleManager.registerInstance(original);
      const resolved = moduleManager.resolve(original);

      assert.strictEqual(resolved, original);
    });

    it('should return throw for unknown modules', function() {
      assert.throws(() => {
        moduleManager.resolve('non-existent');
      }, /Cannot resolve non-existent/);
    });
  });
});
