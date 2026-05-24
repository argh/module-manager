"use strict";


import { Configurator, SchemaResolver, Schema, CompiledSchema } from '@versionzero/configurator';
import { deepMerge, deepValue } from '@versionzero/configurator/helpers';
import { ModuleError } from './module-error.js';
import { Module } from './module.js';
import { ModuleRepo } from './module-repo.js';

/** @import {ModuleConstructable, ModuleOptions} from './types.js' */

/**
 * @typedef ModuleManagerOptions
 * @property {number} [lifecycleTimeoutMillis] - Timeout for lifecycle methods.
 * @property {Configurator} [configurator] - Optional configurator instance to use.
 * @property {Schema|CompiledSchema|object} [schema]
 */

const LIFECYCLE_DEFAULT_TIMEOUT = 30 * 1000;

/**
 * Simple dependency injection container with lifecycle management.
 */
export class ModuleManager
{
  /**
   * @returns {ModuleOptions}
   */
  static get moduleInfo() {
    return {
      name: 'module-manager',
      schema: new Schema('object')
        .property('lifecycleTimeoutMillis',
          new Schema('number').validator('$positive')
                              .default(LIFECYCLE_DEFAULT_TIMEOUT)
                              .meta('description', 'timeout for lifecycle methods')
                              .meta('omitFromSerialize', true)
                              .meta('hidden', true)
                              .meta('advanced', true)),
      inject: true
    }
  }

  /** @type {ModuleRepo} */
  #repo;

  /** @type {Configurator} */
  #configurator;

  /**
   * @type {number}
   * @internal
   */
  lifecycleTimeoutMillis = LIFECYCLE_DEFAULT_TIMEOUT;

  /**
   * Create a new `ModuleManager` instance.
   *
   * You can provide your own `Configurator` or `Schema` (but not both), or you can access the
   *
   * @param {object} [options]
   * @param {Schema} [options.schema] - optional existing schema that should be augmented
   * @param {Configurator} [options.configurator] - optional existing Configurator to use
   */
  constructor(options) {

    if (options?.schema && options?.configurator) {
      throw new ModuleError('Only initialize ModuleManager with either a Configurator or a Schema, not both');
    }

    /** @type {Configurator} */
    this.#configurator = options?.configurator ?? new Configurator({schema: options?.schema ?? new Schema('object')});

    if (!(this.#configurator.schema instanceof Schema)) {
      throw new ModuleError(`Configurator must be defined with a valid mutable Schema`);
    }


    this.#repo = new ModuleRepo(this.#configurator);

    /**
     * Available for other modules to request application shutdown.
     *
     * Modules can get the `ModuleManager` injected using DI, and call `.abortController.abort()`.
     *
     * @type {AbortController}
     */
    this.abortController = new AbortController();

    // Self-register ourselves as a module
    this.registerInstance(this, {lifecycle: false});
    this.registerInstance(this.configurator, {lifecycle: false});
  }

  /**
   * Get the `Configurator` in use by the `ModuleManager`.
   *
   * Only getter access is provided; cannot be changed after construction.
   *
   * @type {Configurator}
   */
  get configurator() {
    return this.#configurator;
  }

  /**
   * Get the `SchemaResolver` that is being used to hold module schemas and reference schemas.
   *
   * Only getter access is provided; cannot be changed after construction.
   *
   * @type {SchemaResolver}
   */
  get resolver() {
    return this.#configurator.resolver;
  }

  /**
   * Get the top-level `Schema` being built and managed by `ModuleManager`.
   *
   * Only getter access is provided; cannot be changed after construction.
   *
   * @type {Schema}
   */
  get schema() {
    // @ts-ignore - we enforced the correct type
    return this.#configurator.schema;
  }


  /**
   * Register a module with a `ModuleClass` that can be instantiated via a no-arguments constructor
   *
   * A well-formed `ModuleClass` will either provide a `moduleInfo` static property containing multiple module
   * settings, or individual static properties for each setting.  For example, `.moduleInfo.name` or `.moduleName`.
   *
   * Modules are stored internally keyed by the pascal-cased version of their name.
   *
   * @param {ModuleConstructable} ModuleClass - Class or factory function with static metadata.
   * @param {ModuleOptions} [options] - Optional module properties
   * @returns {this}
   */
  register(ModuleClass, options) {
    const moduleDefinition = Module.define(ModuleClass, options);
    this.#repo.register(moduleDefinition, options);

    return this;
  }

  /**
   * Register a pre-instantiated module instance.
   * @param {object} instance - Pre-created module instance.
   * @param {ModuleOptions} [options] - Optional overrides (e.g. name)
   * @returns {this}
   */
  registerInstance(instance, options) {
    const moduleDefinition = Module.defineInstance(instance, options);
    this.#repo.register(moduleDefinition, options);
    return this;
  }

  /**
   * Get a previously registered module by name or `ModuleClass`.
   * @param {string|ModuleConstructable} moduleRequest
   * @returns {Module|undefined}
   */
  getModule(moduleRequest) {
    return this.#repo.getModule(moduleRequest);
  }

  /**
   * Get the instantiated value of a previously registered module by name or `ModuleClass`.
   * @param {string} moduleRequest
   * @returns {any}
   */
  getModuleInstance(moduleRequest) {
    if (!this.#repo.getModule(moduleRequest)) {
      throw new ModuleError(`Cannot resolve non-existent module "${moduleRequest}`);
    }
    return this.#repo.getModule(moduleRequest)?.getInstance();
  }

  /**
   * Find the module that has the provided instance (if any).
   * @param {!any} instance
   * @returns {Module|undefined}
   */
  findInstanceModule(instance) {
    return this.#repo.findInstanceModule(instance);
  }

  /**
   * Get all instantiated modules in dependency order.
   * @returns {Module[]}
   */
  getInstantiatedModules() {
    return this.#repo.getInstantiatedModules();
  }

  /**
   * Register a module reference
   * @param {string|ModuleConstructable} referenceRequest
   * @param {object} options
   * @returns {this}
   */
  reference(referenceRequest, options) {
    const moduleReference = this.#repo.getReference(referenceRequest);

    if (options?.defaultModuleName !== undefined) {
      moduleReference.defaultModuleName = options.defaultModuleName;
    }
    if (options?.dynamicModuleName !== undefined) {
      moduleReference.dynamicModuleName = options.dynamicModuleName;
    }
    return this;
  }

  /**
   * Clear configuration-driven instances and reference resolutions.
   *
   * Does not clear instances assigned via `registerInstance`.
   *
   * Not intended for normal lifecycle use; active instances may
   * hold references to each other that will keep them running.
   * Ensure everything is terminated before calling.
   */
  clear() {
    this.#repo.clear();
  }

  /**
   * @param {string} methodName
   * @param {object} [options]
   * @returns {Promise<void>}
   */
  async invokeLifecycleMethod(methodName, options) {

    /** @type {Set<Promise<void>>} */
    const inProgress = new Set();

    const instantiatedModules = this.#repo.getInstantiatedModules();

    for (const moduleDefinition of instantiatedModules) {
      if (!moduleDefinition.lifecycle) {
        continue;
      }
      const p = moduleDefinition.callLifecycleMethod(methodName, {timeoutMillis: this.lifecycleTimeoutMillis, ...options});

      inProgress.add(p);
      p.finally(() => { inProgress.delete(p)})
    }
    // todo - think about this, it's kind of weird.
    while (inProgress.size > 0) {
      await Promise.all(inProgress.values());
    }
  }

  /**
   * @param {string} methodName
   * @param {object} [options]
   * @returns {Promise<void>}
   */
  async invokeMainMethod(methodName, options) {
    const args = options?.args ?? [];

    const instantiatedModules = this.#repo.getInstantiatedModules();

    const instances = instantiatedModules.map(m => m.instance).filter(instance => typeof instance[methodName] === 'function');
    const promises = instances.map(instance => instance[methodName].apply(instance, ...args));
    if (promises.length === 0) {
      return;
    }

    promises.push(new Promise(resolve => {
      this.abortController.signal.addEventListener('abort', resolve, {once: true});
    }));

    return Promise.race(promises);
  }

  /**
   * @param {object} context
   * @returns {Promise<any>}
   */
  async configure(context) {
    const mainModule = this.#repo.getMainModule();

    mainModule?.getInstance();
    const configureContext = {appName: mainModule?.name ?? 'app', ...context};
    return await this.configurator.configure(configureContext);
  }

  /**
   * @param {any} config
   * @param {boolean} [reload]
   * @returns {Promise<void>}
   */
  async initModules(config, reload = false) {

    const instantiatedModules = this.#repo.getInstantiatedModules();

    for (const moduleDefinition of instantiatedModules) {
      if (!moduleDefinition.lifecycle) {
        continue;
      }
      if (reload && !moduleDefinition.reload) {
        continue;
      }

      //const moduleConfig = moduleDefinition.config;
      const moduleConfig = deepValue(config, moduleDefinition.path);

      if (moduleDefinition.inject) {
        deepMerge(moduleDefinition.instance, moduleConfig)
      }

      const configArgument = (moduleDefinition.initConfig === 'full')? config : moduleConfig;
      await moduleDefinition.callLifecycleMethod('init', {args: [configArgument], timeoutMillis: this.lifecycleTimeoutMillis});
    }
  }

  /**
   * Main call that choreographs the entire module graph lifecycle.
   *
   * 1. Uses `Configurator` to create configuration based on the aggregated module `Schema` definitions.
   * 2. Initializes and starts all referenced modules in dependency order.
   * 3. Awaits the `main` module (if any).
   * 4. Stops and terminates the modules.
   * 5. Exits.
   *
   *
   * @param {any} context
   * @returns {Promise<void>}
   */
  async run(context = {}) {

    // It's up to the caller to handle errors.
    this._runningContext = context;
    this.abortController = new AbortController();
    try {
      const config = await this.configure(context);
      await this.initModules(config);
      await this.invokeLifecycleMethod('start', {args: [this.abortController]});
      await this.invokeMainMethod('main');
    }
    catch (error) {
      this._exitError = error;
      this._exitCode = 1;
    }
    this.abortController.abort();
    try {
      await this.invokeLifecycleMethod('stop');
    }
    catch (error) {
      if (!this._exitError) {
        this._exitError = error;
        this._exitCode = 1;
        this.running = false;
      }
    }
    delete this._runningContext;
    await this.invokeLifecycleMethod('terminate', {args: [this._exitCode ?? 0, this._exitError]});

    // Ideally, the app should have exited by now.  If not, we'll trust that the calling
    // code will handle the error.

    if (this._exitError) {
      throw this._exitError;
    }
  }

  async reload() {
    if (!this._runningContext) {
      throw new Error('not running, cannot reload');
    }
    const config = await this.configure(this._runningContext);

    await this.initModules(config, true);
  }

  done(code = 0) {
    this._exitCode = code;
    this.abortController?.abort();
  }
  fatal(code, error) {
    this._exitError = error;
    this._exitCode = 1;
    this.abortController?.abort();
  }

}

