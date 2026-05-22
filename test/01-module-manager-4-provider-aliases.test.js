import { strict as assert } from 'assert';
import { ModuleManager } from '../src/module-manager.js';
import { Schema } from '@versionzero/configurator';

describe('ModuleManager - Provider Aliases', function() {
  let moduleManager;

  beforeEach(function() {
    moduleManager = new ModuleManager();
  });

  describe('Provides Mechanism', function() {
    it('should create provider aliases using provides option', async function() {
      class FileStorage {
        static moduleInfo = {
          schema: new Schema('object').property('path', new Schema('string').default('/tmp')),
          provides: 'storage'
        };
        getIdentity() { return 'file'; }
      }

      class S3Storage {
        static moduleInfo = {
          schema: new Schema('object').property('bucket', new Schema('string').default('default-bucket')),
          provides: 'storage'
        };
        getIdentity() { return 's3'; }
      }

      class App {
        static moduleInfo = {
          schema: new Schema('object').property('storage', new Schema('storage').required()),
          isMain: true
        };

        init(config) {
          this.storage = config.storage;
        }
      }

      moduleManager.register(FileStorage);
      moduleManager.register(S3Storage);
      moduleManager.register(App);

      // Test with file storage
      await moduleManager.run({
        argv: ['--storage=file-storage'],
        defaults: {
          fileStorage: { path: '/custom/path' }
        }
      });

      let app = moduleManager.getModuleInstance('app');
      const fileStorage = moduleManager.getModuleInstance('file-storage');
      assert.strictEqual(app.storage, fileStorage);

      // Reset and test with S3 storage
      moduleManager = new ModuleManager();
      moduleManager.register(FileStorage);
      moduleManager.register(S3Storage);
      moduleManager.register(App);

      await moduleManager.run({
        argv: ['--storage', 's3-storage'],
        defaults: {
          s3Storage: { bucket: 'my-bucket' }
        }
      });

      app = moduleManager.getModuleInstance('app');
      const s3Storage = moduleManager.getModuleInstance('s3storage');
      assert.strictEqual(app.storage, s3Storage);

      // Reset and test a single matching storage

      moduleManager = new ModuleManager();
      moduleManager.register(FileStorage);
      moduleManager.register(App);

      await moduleManager.run({argv:[]});

      app = moduleManager.getModuleInstance('app');
      assert.strictEqual(app.storage?.getIdentity(), 'file' );
    });

    it('should maintain exclusivity between providers', async function() {
      class LocalCache {
        static moduleInfo = {
          schema: new Schema().property('size', new Schema('number').default(100)),
          provides: 'cache'
        };
      }

      class RedisCache {
        constructor() {
          console.log('RedisCache constructor');
        }
        static moduleInfo = {
          schema: new Schema().property('host', new Schema('string').default('localhost')),
          provides: 'cache'
        };
      }

      moduleManager.register(LocalCache);
      moduleManager.register(RedisCache);

      moduleManager.getModuleInstance('localCache');  // first one to resolve wins

      // Configuring one should work
      const config = await moduleManager.configurator.configure({
        argv: [],
        defaults: {
          localCache: { size: 500 }
        }
      }, true);

      assert.equal(config.localCache.size, 500);
      assert.equal(config.redisCache?.host, undefined);
    });

    it('should register a dynamic module reference', async function() {
      class FileLogger {}
      class ConsoleLogger {}

      moduleManager.register(FileLogger);
      moduleManager.register(ConsoleLogger);

      moduleManager.reference('TestLogger', {
        dynamicModuleName: (alias, config) => {
          if (config?.app?.useFileLogging === true) {
            return 'file-logger';
          }
          else if (config?.app?.useFileLogging === false) {
            return 'console-logger';
          }
          else {
            return undefined;
          }
        }
      });

      class App {
        static moduleInfo = {
          schema: new Schema()
            .property('logger', new Schema('TestLogger'))
            .property('useFileLogging', new Schema('boolean').default(false)),
          isMain: true
        };

        init(config) {
          this.logger = config.logger;
        }
      }

      moduleManager.register(App);

      // Test with file logger
      await moduleManager.run({
        argv: [],
        defaults: {
          app: {
            useFileLogging: true
          }
        }
      });

      let app = moduleManager.getModuleInstance('app');
      const fileLogger = moduleManager.getModuleInstance('file-logger');
      assert.strictEqual(app.logger, fileLogger);

      // Reset and test with console logger
      moduleManager = new ModuleManager();
      moduleManager.register(FileLogger);
      moduleManager.register(ConsoleLogger);
      moduleManager.reference('TestLogger', {dynamicModuleName: (alias, config) => {
          if (config?.app?.useFileLogging === undefined) {
            return undefined;
          }
          if (config?.app?.useFileLogging) {
            return 'file-logger';
          }
          else {
            return 'console-logger';
          }
        }});
      moduleManager.register(App);

      await moduleManager.run({
        argv: [],
        defaults: {
          app: {
            useFileLogging: false
          }
        }
      });

      app = moduleManager.getModuleInstance('app');
      const consoleLogger = moduleManager.getModuleInstance('console-logger');
      assert.strictEqual(app.logger, consoleLogger);

    });
  });
});
