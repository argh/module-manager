import { strict as assert } from 'assert';
import { ModuleManager } from '../src/module-manager.js';
import { Schema } from '@versionzero/configurator';

describe('ModuleManager - Advanced Patterns', function() {
  let moduleManager;

  beforeEach(function() {
    moduleManager = new ModuleManager();
  });

  describe('Module Definitions', function() {
    it('should support internal module definitions', async function() {
      class InternalModule {
        static moduleInfo = {
          schema: new Schema()
            .property('optionA', new Schema('string').default('A')),
          inject: true
        };
      }

      class HelperModule {
        static moduleInfo = {
          schema: new Schema()
            .property('optionB', new Schema('string').default('B'))
            .property('internal', new Schema('Internal')),
          definitions: [{ModuleClass: InternalModule, provides: 'Internal'}],
          inject: true,
          provides: 'Helper'
        }
      }

      class App {
        static moduleInfo = {
          schema: new Schema()
            .property('optionC', new Schema('string').default('C'))
            .property('helper', new Schema('Helper')),
          definitions: [HelperModule],
          inject: true,
          isMain: true
        };
      }
      moduleManager.register(App);
      await moduleManager.run({argv:[]});

      const app = moduleManager.getModuleInstance('app');

      assert.equal(app?.optionC, 'C');
      assert.equal(app?.helper?.optionB, 'B');
      assert.equal(app?.helper?.internal?.optionA, 'A');

    })
  })

  describe('Module Metadata Inheritance', function() {
    it('should support inheritance of module configurables', async function() {
      class BaseService {
        static moduleSchema = new Schema()
          .property('baseOption', new Schema('string').default('base-default'));
      }

      class ExtendedService extends BaseService {
        static moduleSchema = new Schema()
          .property('extendedOption', new Schema('string').default('extended-default'));
        static moduleInject = true;
      }

      moduleManager.registerInstance(new ExtendedService());
      await moduleManager.run({argv:[]});

      const service = moduleManager.getModuleInstance('extended-service');
      assert.equal(service.baseOption, 'base-default');
      assert.equal(service.extendedOption, 'extended-default');
    });

    it('should support various module metadata patterns', async function() {
      // Using moduleInfo pattern
      class ServiceA {
        static moduleInfo = {
          name: 'service-alpha',
          schema: new Schema()
            .property('optionA', new Schema('string').default('A')),
          inject: true
        };
      }

      // Using individual module* properties
      class ServiceB {
        static moduleName = 'service-beta';
        static moduleSchema = new Schema()
          .property('optionB', new Schema('string').default('B'));
        static moduleInject = true;
      }

      // Using options in register call
      class ServiceC {}

      moduleManager.register(ServiceA);
      moduleManager.register(ServiceB);
      moduleManager.register(ServiceC, {
        name: 'service-gamma',
        schema: new Schema()
          .property('optionC', new Schema('string').default('C')),
        inject: true
      });

      const serviceA = moduleManager.getModuleInstance('service-alpha');
      const serviceB = moduleManager.getModuleInstance('service-beta');
      const serviceC = moduleManager.getModuleInstance('service-gamma');

      await moduleManager.run({argv:[]});


      assert.equal(serviceA.optionA, 'A');
      assert.equal(serviceB.optionB, 'B');
      assert.equal(serviceC.optionC, 'C');
    });
  });

  describe('Complex Configuration Trees', function() {
    it('should handle nested configuration objects', async function() {
      class NestedConfigModule {
        static moduleInfo = {
          schema: new Schema()
            .property('database', new Schema()
              .property('host', new Schema('string').default('localhost'))
              .property('port', new Schema('number').default(5432))
              .property('credentials', new Schema()
                .property('username', new Schema('string').default('admin'))
                .property('password', new Schema('string').default('password')))),
          inject: true
        };
      }

      moduleManager.registerInstance(new NestedConfigModule());

      await moduleManager.run({
        argv:[],
        defaults: {
          nestedConfigModule: {
            database: {
              host: 'db.example.com',
              credentials: {
                username: 'custom-user'
              }
            }
          }
        }
      });
      const module = moduleManager.getModuleInstance('nested-config-module');

      assert.equal(module.database.host, 'db.example.com');
      assert.equal(module.database.port, 5432);
      assert.equal(module.database.credentials.username, 'custom-user');
      assert.equal(module.database.credentials.password, 'password');
    });
  });

  describe('Multiple Providers', function() {
    it('should allow multiple providers and wildcards', async function() {
      class FooPlugin {
        static moduleInfo = {
          name: 'foo',
          schema: new Schema()
            .property('p', new Schema('string').default('foo')),
          provides: 'Plugin'
        };
      }
      class BarPlugin {
        static moduleInfo = {
          name: 'bar',
          schema: new Schema()
            .property('p', new Schema('string').default('bar')),
          provides: 'Plugin'
        }
      }
      class QuxPlugin {
        static moduleName = 'qux';
        static moduleSchema = new Schema()
          .property('p', new Schema('string').default('qux'));
        static moduleProvides = 'Plugin';
      }
      class App {
        static moduleInfo = {
          schema: new Schema()
            .property('plugins', new Schema('array')
              .property('*', new Schema('Plugin'))),
          isMain: true
        }
      }
      moduleManager.register(FooPlugin);
      moduleManager.register(BarPlugin);
      moduleManager.register(QuxPlugin);
      moduleManager.register(App);
      await moduleManager.run({
        argv:['--plugins=foo,qux'],
        defaults: {
          app: {
            plugins: ['foo', 'bar', 'qux']
          }
        }
      });
      let app = moduleManager.getModuleInstance('app');
      assert.equal(app.plugins.length, 2 );
      assert.equal(app.plugins[0].p, 'foo' );
      assert.equal(app.plugins[1].p, 'qux' );

      // we should not have instantiated the bar module:
      const fooModule = moduleManager.getModule('foo');
      assert.notEqual(fooModule.instance, undefined );
      const barModule = moduleManager.getModule('bar');
      assert.equal(barModule.instance, undefined)
      const quxModule = moduleManager.getModule('qux');
      assert.notEqual(quxModule.instance, undefined );


      moduleManager = new ModuleManager();
      moduleManager.register(FooPlugin);
      moduleManager.register(BarPlugin);
      moduleManager.register(QuxPlugin);
      moduleManager.register(App);
      await moduleManager.run({
        argv:[],
        defaults: {
          app: {
            plugins: '*'
          }
        }
      });
      app = moduleManager.getModuleInstance('app');
      assert.equal(app.plugins.length, 3 );
      assert.equal(app.plugins[0].p, 'foo' );
      assert.equal(app.plugins[1].p, 'bar' );
      assert.equal(app.plugins[2].p, 'qux' );


    })
  })

  describe('Dynamic Providers', function() {
    it('should support dynamic provider selection based on configuration', async function() {
      class FileStorage {
        static moduleInfo = {
          schema: new Schema()
            .property('path', new Schema('string').default('/tmp'))
        };
        getType() { return 'file'; }
      }

      class S3Storage {
        static moduleInfo = {
          schema: new Schema()
            .property('bucket', new Schema('string'))
        };
        getType() { return 's3'; }
      }

      class App {
        static moduleInfo = {
          schema: new Schema()
            .property('storageType', new Schema('string').default('file').required())
            .property('storage', new Schema('storage')),
          isMain: true,
          inject: true
        };
      }

      moduleManager.register(FileStorage);
      moduleManager.register(S3Storage);

      // Register a resolver to enable dynamic resolution
      moduleManager.reference('storage', {dynamicModuleName: (alias, config) => {
        if (config?.app?.storageType === undefined) {
          return undefined;
        }
        // Use the storageType field to determine which provider to use
        if (config?.app?.storageType === 's3') {
          return 's3-storage';
        } else {
          return 'file-storage';
        }
      }});

      moduleManager.register(App);

      // Test with file storage (default)
      await moduleManager.run({argv:[]});
      let app = moduleManager.getModuleInstance('app');
      assert.equal(app.storage.getType(), 'file');

      // Reset and test with S3 storage
      moduleManager = new ModuleManager();
      moduleManager.register(FileStorage);
      moduleManager.register(S3Storage);
      moduleManager.reference('storage', {dynamicModuleName: (value, config) => {
        if (value !== 'storage') {
          return value;
        }
        if (config?.app?.storageType === undefined) {
          return undefined;
        }
        if (config?.app?.storageType === 's3') {
          return 's3storage';
        } else {
          return 'file-storage';
        }
      }});
      moduleManager.register(App);

      await moduleManager.run({
        argv:[],
        defaults: {
          app: { storageType: 's3' },
          s3Storage: { bucket: 'my-bucket' }
        },
        overrides: {
        app: { storage: 's3-storage'}
        }
      });

      app = moduleManager.getModuleInstance('app');
      assert.equal(app.storage?.getType(), 's3');
    });
  });
});
