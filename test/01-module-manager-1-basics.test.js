import { strict as assert } from 'assert';
import { ModuleManager } from '../src/module-manager.js';

describe('ModuleManager - Basic Functionality', function() {
  let moduleManager;

  beforeEach(function() {
    moduleManager = new ModuleManager();
  });

  describe('Module Registration', function() {
    it('should register a class module', function() {
      class TestModule {
        static moduleName = 'test-module';
      }

      moduleManager.register(TestModule);

      const definition = moduleManager.getModule('test-module');
      assert.equal(definition.name, 'TestModule');
    });

    it('should register a module with name from class name', function() {
      class UserManager {}

      moduleManager.register(UserManager);
      const definition = moduleManager.getModule('UserManager');
      assert.equal(definition.name, 'UserManager');
    });

    it('should register a module with explicit name', function() {
      class SomeClass {}

      moduleManager.register(SomeClass, { name: 'explicit-name' });
      const definition = moduleManager.getModule('explicit-name');
      assert.equal(definition.name, 'ExplicitName');
    });

    it('should throw when registering a module without a name', function() {
      assert.throws(() => {
        moduleManager.register(function() {});
      }, /Module definitions require a name/);
    });

    it('should throw when registering a duplicate module, unless they are identical', function() {
      class DuplicateModule {}
      class AnotherDuplicateModule {}

      moduleManager.register(DuplicateModule);
      moduleManager.register(DuplicateModule);
      assert.throws(() => {
        moduleManager.register(AnotherDuplicateModule, { name: 'duplicate-module' });
      }, /Module "DuplicateModule" already registered/);
    });
  });

  describe('Instance Registration', function() {
    it('should register a pre-instantiated module', function() {
      class TestModule {}
      const instance = new TestModule();

      moduleManager.registerInstance(instance);
      assert.strictEqual(moduleManager.getModule('test-module')?.instance, instance);
    });

    it('should register an instance with explicit name', function() {
      class TestModule {}
      const instance = new TestModule();

      moduleManager.registerInstance(instance, { name: 'custom-instance' });
      assert.strictEqual(moduleManager.getModule('custom-instance')?.instance, instance);
    });
  });


});
