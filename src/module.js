import { toCamelCase, toPascalCase } from '@versionzero/configurator/helpers';
import { ModuleError, TimeoutError } from './module-error.js';
import { Schema, SchemaPolicy } from '@versionzero/configurator';
import { setTimeout } from 'node:timers/promises';

/** @import {ModuleConstructable, ModuleOptions} from './types.js' */

/**
 * An instance of a `Module` managed by `ModuleManager`.
 *
 * Do not construct directly.
 */
export class Module
{
  /**
   * @param {ModuleConstructable} ModuleClass
   * @param {ModuleOptions} [options]
   * @returns {Module}
   * @internal
   */
  static define(ModuleClass, options) {
    return new Module(ModuleClass, options);
  }

  /**
   * @param {!any} instance
   * @param {ModuleOptions} [options]
   * @returns {Module}
   * @internal
   */
  static defineInstance(instance, options) {
    if (instance === null || typeof instance !== 'object') {
      throw new ModuleError('Instance must be an object');
    }
    let ModuleClass = instance.constructor;

    if (typeof ModuleClass !== 'function' || instance.constructor === Object) {
      if (!options?.name) {
        throw new ModuleError('A module name is required for this instance');
      }
      ModuleClass = () => instance;
      ModuleClass.prototype = Object.getPrototypeOf(instance);
      Object.defineProperty(ModuleClass, 'name', {value: options.name, writable: false, enumerable: false, configurable: true});
    }
    return Module.define(ModuleClass, {...options, instance});
  }

  /** @type {new () => any} */
  #ModuleClass;

  /** @type {string} */
  #name;

  /**
   * Construct a module.  Must provide a ModuleClass.
   * @param {ModuleConstructable} ModuleClass
   * @param {ModuleOptions} options
   * @internal
   */
  constructor(ModuleClass, options = {}) {
    this.#ModuleClass = ModuleClass ?? options.ModuleClass;

    if (!this.ModuleClass) {
      throw new ModuleError('Module definitions require a ModuleClass');
    }
    if (typeof this.ModuleClass !== 'function') {
      throw new ModuleError('ModuleClass must be a constructor function');
    }
    this.#name = toPascalCase(options.name ?? this._getModuleSetting('name') ?? this.ModuleClass.name)
    if (!this.#name) {
      throw new ModuleError('Module definitions require a name');
    }
    this.instance = options.instance;
    this.managed = options.managed ?? this._getModuleSetting('managed') ?? !!options.instance;
    this.reload = options.reload ?? this._getModuleSetting('reload') ?? false;
    const definitions = options.definitions ?? this._getModuleSetting('definitions') ?? []; //
    this.definitions = Array.isArray(definitions)? definitions : [];
    //this.selections = options.selections ?? this._getModuleSetting('selections') ?? [];  // fixme

    const optionsSchema = (options.schema? Schema.createFromModel(options.schema) : undefined)
    this.schema = optionsSchema ?? this._getModuleSchema() ?? new Schema();


    this.inject = options.inject ?? this._getModuleSetting('inject');

    this.schema.meta('ModuleName', this.#name);
    if (this.schema.options.default === undefined) {
      this.schema.default({});
    }
    this.schema.normalizers([(value, target, location, options) => {
      if (this.path && this.path !== location.path) {
        throw new ModuleError(`Module ${this.name} config cannot be attached to both "${this.path}" and "${location.path}"`);
      }
      this.path = location.path;  // need to make sure this isn't in the schema multiple times!
      const needsInjection = location.schema.hasChildren && typeof this.ModuleClass.prototype[this.lifecycleInit] !== 'function';
      this.inject ??= needsInjection;
      this.compiledSchema = location.schema;
      return value;

    }], SchemaPolicy.PREPEND)

    this.schema.condition(options.condition ?? (() => (this.instance !== undefined)))

    this.initConfig = options.initConfig ?? this._getModuleSetting('config') ?? 'module';

    let provides = options.provides ?? this._getModuleSetting('provides') ?? [];

    if (provides && !Array.isArray(provides)) {
      provides = [provides];
    }

    this.provides = provides.map(p => toPascalCase(p));  // idea: what if it could be a class like ModuleClass, leading to an instanceof enforcement?

    this.lifecycle  = options.lifecycle ?? this._getModuleSetting('lifecycle') ?? true;
    this.lifecycleInit = options.lifecycleInit ?? this._getModuleSetting('lifecycleInit') ?? 'init';
    this.lifecycleStart = options.lifecycleStart ?? this._getModuleSetting('lifecycleStart')?? 'start';
    this.lifecycleMain = options.lifecycleMain ?? this._getModuleSetting('lifecycleMain') ?? 'main';
    this.lifecycleStop = options.lifecycleStop ?? this._getModuleSetting('lifecycleStop') ?? 'stop';
    this.lifecycleTerminate = options.lifecycleTerminate ?? this._getModuleSetting('lifecycleTerminate') ?? 'terminate';

    const hasMain = (typeof this.ModuleClass.prototype[this.lifecycleMain] === 'function');
    this.isMainModule = options.isMain ?? this._getModuleSetting('isMain') ?? hasMain;
    /** @type { boolean } */
    const needsInjection = Boolean(Object.values(this.schema.properties).length) && typeof this.ModuleClass.prototype[this.lifecycleInit] !== 'function';

    this.inject = options.inject ?? this._getModuleSetting('inject') ?? needsInjection;
  }
  /**
   * The name of the module.
   *
   * @type {string}
   */
  get name() {
    return this.#name;
  }

  /** @type {ModuleConstructable} */
  get ModuleClass() {
    return this.#ModuleClass;
  }

  /**
   * Return the module singleton instance (constructing it if necessary)
   *
   * @returns {any}
   */
  getInstance() {
    if (this.instance) {
      return this.instance;
    }
    try {
      this.instance = new this.ModuleClass();
    }
    catch (error) {
      throw new ModuleError(`Could not instantiate module ${this.name}: ${error.message}`);
    }
    return this.instance;
  }

  checkInstance(instance) {
    if (this.ModuleClass) {
      if (instance instanceof this.ModuleClass) {
        return instance;
      }
      throw new ModuleError(`Instance value is incompatible with ${this.name}`);
    }
    return instance;  // todo - handle other module types
  }

  clear() {
    if (!this.managed) {
      this.instance = undefined;
    }
  }

  /**
   * @param {ModuleConstructable} ModuleClass
   * @param {string} setting
   * @returns {undefined|any}
   * @internal
   */
  static getModuleSetting(ModuleClass, setting) {
    let currentClass = ModuleClass;

    while (currentClass) {

      const directProperty = `module${toPascalCase(setting)}`;
      const moduleProperty = toCamelCase(setting);

      const settingValue = currentClass[directProperty] ?? currentClass.moduleInfo?.[moduleProperty];

      if (settingValue) {
        return settingValue;
      }

      currentClass = Object.getPrototypeOf(currentClass);

      if (currentClass === Function.prototype || currentClass === null) {
        break;
      }
    }
    return undefined;
  }

  /**
   * @param {ModuleConstructable} ModuleClass
   * @returns {string|undefined}
   * @internal
   */
  static getModuleName(ModuleClass) {
    const moduleName = Module.getModuleSetting(ModuleClass, 'name') ?? ModuleClass?.name;
    return (typeof moduleName === 'string')? toPascalCase(moduleName) : undefined;
  }

  _getLifecycleMethodName(method) {
    const name = `lifecycle${toPascalCase(method)}`;
    return this[name] ?? method;
  }

  _getModuleSetting(setting) {
    return Module.getModuleSetting(this.ModuleClass, setting);
  }


  _getModuleSchema() {
    let currentClass = this.ModuleClass;
    let schema;

    while (currentClass) {
      const classSchema = currentClass['moduleSchema'] ?? currentClass.moduleInfo?.['schema'];

      if (!schema) {
        schema = classSchema? Schema.createFromModel(classSchema) : new Schema('object').meta('internal');
      }
      else if (classSchema) {
        schema.extend(classSchema);
        if (classSchema.base && !schema.base) {
          schema.base = classSchema.base;
        }
      }
      currentClass = Object.getPrototypeOf(currentClass);

      if (currentClass === Function.prototype || currentClass === null) {
        break;
      }
    }
    return schema;
  }

  /**
   * @param {string} lifecycle
   * @param {object} [options]
   * @returns {Promise<void>}
   * @internal
   */
  async callLifecycleMethod(lifecycle, options) {
    const name = `lifecycle${toPascalCase(lifecycle)}`;
    const methodName = this[name] ?? lifecycle;

    return this.callWithTimeout(methodName, options);
  }

  /**
   * @param {string} methodName
   * @param {object} [options]
   * @return {Promise<void>}
   * @internal
   */
  async callWithTimeout(methodName, options) {
    if (!this.instance) {
      return;
    }

    const instance = this.instance;
    const instanceFunction = this.instance[methodName];

    if (!instanceFunction) {
      return;
    }

    const description = {}.toString.call(instanceFunction);
    if (description !== "[object Function]" && description !== "[object AsyncFunction]") {
      throw new Error(`${methodName} is not a function`)
    }

    const cancelTimeout = new AbortController();
    const cancelTask = new AbortController();
    const timeoutMillis = options?.timeoutMillis ?? 10000;

    const moduleName = this.name;
    function timeout() {
      const start = process.hrtime.bigint();
      return setTimeout(timeoutMillis, undefined, {signal: cancelTimeout.signal}).then(() => {
        cancelTask.abort();
        const duration = Number(process.hrtime.bigint() - start) / 1e6;

        throw new TimeoutError(`"${methodName}" lifecycle timeout for ${moduleName}`, {duration});
      });
    }

    const args = options?.args ?? [];
    function task() {
      const callArgs = [...args, {signal: cancelTask.signal}];

      const executeAsync = async () => {
        return instanceFunction.apply(instance, callArgs);
      };
      return executeAsync().finally(() => {
        cancelTimeout.abort();
      });
    }

    return Promise.race([task(), timeout()]);
  }
}