"use strict";

import { setTimeout } from 'node:timers/promises';
import { Configurator, ConfigurationSchema } from '@versionzero/configurator';
import { ConfigurationSource } from '@versionzero/configurator/sources';
import { deepMerge, deepValue, toCamelCase, toKebabCase } from '@versionzero/configurator/utils';
import { ModuleError, TimeoutError } from './module-error.js';
import { ModuleDefinition } from './module-definition.js';

const LIFECYCLE_DEFAULT_TIMEOUT = 30 * 1000;

/**
 * @module ModuleManager
 * Simple dependency injection container with lifecycle management.
 */
export class ModuleManager extends ConfigurationSource
{
  /**
   * ModuleRegistry module name for DI.
   */
  static get moduleName() { return 'module-manager'; }

  static get moduleInfo() {
    return {
      name: 'module-manager',
      configurables: [
        { field: 'lifecycleTimeoutMillis', type: 'number', description: 'timeout for lifecycle methods', default: LIFECYCLE_DEFAULT_TIMEOUT, validator: '$positive', hidden: true, advanced: true }
      ],
      inject: true
    }
  }

  /**
   * @typedef ModuleManagerOptions
   * @property {number} [lifecycleTimeoutMillis] - Timeout for lifecycle methods.
   * @property {Configurator} [configurator] - Optional configurator instance to use.
   * @property {number} [sequence] - Optional sequence number override to use for configuration prioritization.
   * @property {string} [name] - Optional override name to use for this module.
   */

  /**
   * Create a new ModuleRegistry instance.
   *
   * @param {ModuleManagerOptions} [options]
   */
  constructor(options) {
    super({name: 'module-manager', sequence: options?.sequence || ConfigurationSource.DefaultSequence.MODULES});

    /** @type {number} - Timeout for lifecycle methods.  Defaults to 60 seconds. */
    this.lifecycleTimeoutMillis = LIFECYCLE_DEFAULT_TIMEOUT;

    /** @type {Configurator} */
    this._configurator = options?.configurator ?? new Configurator();
    this._configurator.registerConfigurationSource(this);

    /** @type {Map<string, ModuleDefinition>} - main storage for modules.  Keys are kebab-cased module names. */
    this._modules = new Map();    // name -> { ModuleClass, dependencies, configurables }

    /** @type {Map<string,Set<string>>} - map of provider names to modules that match */
    this._provided = new Map();

    this.abortController = new AbortController();

    // Self-register ourselves as a module
    this.registerInstance(this, {lifecycle: false});
    this.registerInstance(this.configurator, {lifecycle: false});
  }

  /** @type {Configurator} - only a getter, it's read-only after construction */
  get configurator() {
    return this._configurator;
  }

  /**
   * Get the module definition to use as the entry point for "run".
   * At the moment, there can only be one main module, but this may change
   * in the future (elsewhere in the code, it allows for multiple.)
   * (Public, but rarely needed.)
   * @returns {ModuleDefinition|undefined}
   */
  getMainModule() {
    for (let [name, definition] of this._modules) {
      if (definition.isMainModule) {
        return definition;
      }
    }
    return undefined;
  }

  /**
   * Get a module definition.
   * Public, but rarely needed.
   * @param {string} moduleName
   * @returns {ModuleDefinition|undefined}
   */
  getModule(moduleName) {
    return this._modules.get(toKebabCase(moduleName));
  }

  /**
   * @typedef {object} ModuleOptions - optional (override) properties for registering a module.  Prefer the ModuleClass static metadata when feasible.
   * @property {string} [name] - Name of the module.  If not provided, the module name will be derived from module settings or the class name.
   * @property {ConfigurationSchema} [schema] - Parent schema to link under
   * @property {Array<object>} [configurables] - List of configurable fields and children for schema definition.*
   * @property {string} [provides] - If specified, this module can fulfill a provider alias.*
   * @property {boolean} [lifecycle] - If false, this module will not have lifecycle methods called.
   * @property {string} [config] - If "full", the full configuration will be passed to init(), otherwise only the module specific portion.
   * @property {boolean} [isMain] - If true, this module will be registered as the main module.  Only one main module can be registered.
   * @property {boolean} [inject] - If true, this module requests configuration injection.  The lack of an init() method + configurables implies inject=true.
   * @property {object} [instance] - Pre-created instance of the module.  If provided, the module will be registered as a pre-instantiated module.  Prefer registerInstance.
   * @property {string} [lifecycleInit] - Allow alternate name for "init" lifecycle method
   * @property {string} [lifecycleStart] - Allow alternate name for "start" lifecycle method
   * @property {string} [lifecycleMain] - Allow alternate name for "main" lifecycle method
   * @property {string} [lifecycleStop] - Allow alternate name for "stop" lifecycle method
   * @property {string} [lifecycleTerminate] - Allow alternate name for "terminate" lifecycle method
   */

  /**
   * Register a module with a ModuleClass that can be instantiated via a no-arguments constructor
   *
   * A well-formed ModuleClass will either provide a moduleInfo static property containing multiple module
   * settings, or individual static properties for each setting.  For example, .moduleInfo.name or .moduleName.
   *
   * Modules are stored internally keyed by the kebab-cased version of their name.
   * todo - allow multiple "provides"; array/set/etc.
   *        provides = new Set(provides == null ? [] : [provides].flat());
   *
   * @param {Function} ModuleClass - Class or factory function with static metadata.
   * @param {ModuleOptions} [options] - Optional module properties
   */
  register(ModuleClass, options) {

    const moduleDefinition = new ModuleDefinition(ModuleClass, options);

    const moduleName = moduleDefinition.name;

    if (this._modules.has(moduleName)) {
      if (this._modules.get(moduleName).ModuleClass !== ModuleClass) {
        // note that we're optimistically not checking other properties
        throw new ModuleError(`Module ${moduleName} already registered with a different ModuleClass`);
      }
      return this;
    }
    const schemaOptions = {condition: options?.condition ?? (() => (this._modules.get(moduleName).instance !== undefined))};

    if (options?.selector) {
      schemaOptions.selector = options.selector;
    }
    if (options?.selection) {
      schemaOptions.selection = options.selection;
    }

    let parentSchema = options?.schema ?? this.configurator.schema;

    moduleDefinition.schema = parentSchema.child(toCamelCase(moduleName), schemaOptions)
                                          .loadConfigurables(moduleDefinition.configurables);


    if (moduleDefinition.references) {
      const references = Array.isArray(moduleDefinition.references) ? moduleDefinition.references : [moduleDefinition.references];
      for (let reference of references) {
        if (typeof reference === 'function') {
          this.register(reference, {schema: undefined});
        }
        else if (typeof reference === 'object' && reference.ModuleClass) {

          let moduleOptions = {schema: reference.relative? moduleDefinition.schema : undefined, ...reference.options}
          this.register(reference.ModuleClass, moduleOptions);
        }
        else {
          throw new ModuleError(`Module ${moduleName} has unsupported reference ${reference}`);
        }
      }
    }

    const existingMainModule = this.getMainModule();

    if (moduleDefinition.isMainModule && existingMainModule) {
      // todo - consider allowing multiple "main" modules; currently tricky as we use the main module for the app name
      throw new ModuleError(`Cannot register "${moduleName}", a main module "${existingMainModule.name}" is already registered`);
    }

    const typeOptions = {internal: true, ...options, moduleManager: {type: 'module', moduleDefinition}};

    typeOptions.format = () => { return moduleName }

    this.configurator.types.defineType(moduleName,
      (value) => {

        if (moduleDefinition.instance) {
          return moduleDefinition.instance;
        }
        if (value === moduleName || value === true) {
          return moduleDefinition.getInstance();
        }
        else if (value instanceof moduleDefinition.ModuleClass) {
          moduleDefinition.instance = value;
          return value;
        }
        else {
          throw new Error(`Cannot resolve ${moduleName} from ${value}`);
        }
      },
      typeOptions);


    if (moduleDefinition.provides) {
//    todo - support multiple provides?
      this.defineProviderType(moduleDefinition.provides, moduleName);
    }

    if (moduleDefinition.selections) {
      const selections = Array.isArray(moduleDefinition.selections) ? moduleDefinition.selections : [moduleDefinition.selections];
      for (let selection of selections) {

        if (typeof selection === 'function') {
          selection = {module: selection}
        }

        if (!selection.selector) {
          let selectors = Array.from(moduleDefinition.schema.fields.values()).filter(f => f.selector);
          if (selectors.length === 0) {
            throw new ModuleError(`Cannot determine implicit selector as Module ${moduleName} has no fields marked as a selector`)
          }
          else if (selectors.length > 1) {
            throw new ModuleError(`Cannot determine implicit selector as Module ${moduleName} has multiple selector fields: ${parentSchema.fields.filter(f => f.selector).map(f => f.field).join(', ')}`)
          }
          selection.selector = selectors[0].field;
        }

        const selector = selection.selector;

        if (!selector) {
          throw new ModuleError(`Unable to determine selector for module ${moduleName} selections`)
        }
        const moduleReference = selection.module;

        // Modules have their own condition that will override the selector/selection condition.
        // This should normally be fine, but weird code that reuses the same module type in multiple
        // places may behave in an unexpected manner.
        //
        // We attach the selection module schema as a child of this module's schema so that the selection
        // fields are relative to the selector in the way that Configurator expects.
        //
        // The "selection" value is used by CommandLineSource but ignored otherwise.  :-/

        const moduleOptions = {schema: moduleDefinition.schema, selector, selection: selection.selection}

        let module;
        if (typeof moduleReference === 'function') {
          module = this.register(moduleReference, moduleOptions);
        }
        else if (typeof moduleReference === 'object' && moduleReference.ModuleClass) {
          module = this.register(moduleReference.ModuleClass, {...moduleReference.options, ...moduleOptions});
        }
        else {
          throw new ModuleError(`Module ${moduleName} has unsupported selection ${selection}`);
        }
      }
    }

    this._modules.set(moduleName, moduleDefinition);

    return this;
  }
  /**
   * Register a pre-instantiated module instance.
   * @param {Object} instance - Pre-created module instance.
   * @param {ModuleOptions} [options] - Optional overrides (e.g. name)
   */
  registerInstance(instance, options) {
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

    return this.register(ModuleClass, {...options, instance});
  }

  /**
   * Create a Type Resolver for a "provided" type name that will accept
   * assignments that match one of the known providers of that type.
   *
   * Also create a Typed Array Resolver that can accept a list of
   * providers, or can be set to a wildcard "*" to automatically resolve
   * to the full list of known providers.
   *
   * @param {string} providedName
   * @param {string} providerName
   * @returns {ModuleManager}
   */
  defineProviderType(providedName, providerName) {

    if (!providedName) {
      throw new ModuleError('Provider Resolver must be registered with a name');
    }
    providedName = toKebabCase(providedName);

    if (!providerName) {
      throw new ModuleError('Provider Resolver must be associated with a module');
    }
    providerName = toKebabCase(providerName);

    let providers = this._provided.get(providedName);
    if (!providers) {
      providers = new Set([providerName])
      this._provided.set(providedName, providers);
    }
    else {
      providers.add(providerName);
    }

    const moduleInstanceTypeOptions = {moduleManager: {type: 'provided', dependencies: new Set()}};

    const instanceResolver = (value) => {
      let instanceModule = this.resolveModule(value);

      if (providedName !== instanceModule.provides) {
        throw new ModuleError(`Resolved ${instanceModule.name} instance does not provide ${providedName}`);
      }
      moduleInstanceTypeOptions.moduleManager.definition = instanceModule;
      moduleInstanceTypeOptions.moduleManager.dependencies.add(instanceModule.name);
      return instanceModule.instance;
    }

    moduleInstanceTypeOptions.valueDescription = () => { return Array.from(providers).join('|') };
    moduleInstanceTypeOptions.format = (value) => {
      let instanceModule = this.resolveModule(value);
      return instanceModule?.name;
    };

    if (!this.configurator.types.hasType(providedName)) {
      this.configurator.types.defineType(providedName, instanceResolver, moduleInstanceTypeOptions);
    }

    const moduleListTypeOptions = {moduleManager: {type: 'provided-list', dependencies: new Set()}};

    if (!this.configurator.types.hasType(`[${providedName}]`)) {
      this.configurator.types.defineType(`[${providedName}]`, (value) => {
        if (value === '*' || value === '[*]' || (Array.isArray(value) && value.length === 1 && value[0] === '*') ) {
          value = [...providers];
        }
        else if (!Array.isArray(value)) {
          value = [value];
        }
        value.forEach(v => moduleListTypeOptions.moduleManager.dependencies.add(v));
        return value.map(v => instanceResolver(v));
      }, moduleListTypeOptions);
    }
    return this;
  }

  defineModuleType(moduleName) {
    moduleName = toKebabCase(moduleName); // normalize

    const instanceResolver = (value) => {
      let instance = this.resolve(value);
      if (!instance) {
        return undefined;
      }
      let instanceModule = this._findInstanceModule(instance);
      if (instanceModule.name !== moduleName) {
        throw new ModuleError(`Resolved ${instanceModule.name} instance is incompatible with ${moduleName} type`);
      }
      return instance;
    }
  }

  /**
   * Register a Resolver module.
   * @param {string} name
   * @param {function} resolver
   * @returns {ModuleManager}
   */
  defineResolverType(name, resolver) {
    const moduleName = toKebabCase(name);
    if (!moduleName) {
      throw new ModuleError('Resolver Type must be registered with a name');
    }
    if (this._modules.has(moduleName)) {
      throw new ModuleError(`Resolver Type name conflicts with an existing Module ${moduleName}`)
    }
    if (typeof resolver !== 'function') {
      throw new ModuleError('Resolver Module needs a resolver function');
    }

    const typeOptions = { moduleManager: {type: 'resolver', dependencies: new Set()}, valueDescription: 'module-name' }

    typeOptions.format = (value) => {
      let moduleDefinition = this.resolveModule(value);
      return moduleDefinition?.name;
    }

    this.configurator.types.defineType(moduleName,
      (value, config, type) => {
        if (typeOptions.moduleManager.definition?.instance) {
          return typeOptions.moduleManager.definition.instance;
        }

        let results = resolver(value, config, type);

        if (results === undefined) {
          return undefined;
        }

        let moduleDefinition = this.resolveModule(results);
        if (!moduleDefinition) {
          throw new ModuleError(`Unable to resolve ${moduleName}`)
        }
        typeOptions.moduleManager.definition = moduleDefinition;
        return moduleDefinition.getInstance();
      },
      typeOptions
    );
    return this;
  }

  /**
   * Define a constant Type Resolver
   * @param {string} name
   * @param {any} value
   * @returns {ModuleManager}
   */
  defineConstantType(name, value) {
    const typeName = toKebabCase(name);

    this.configurator.types.defineType(typeName, () => value, {moduleManager: {type: 'constant'}, allowUndefined: true});
    return this;
  }

  resolveModule(request) {
    if (request === undefined) {
      return undefined;
    }
    let moduleDefinition;
    if (request instanceof ModuleDefinition) {
      moduleDefinition = request;
    }
    else if (typeof request === 'string') {
      moduleDefinition = this.getModule(request);
    }
    else if (typeof request === 'function') {
      moduleDefinition = this.getModule(ModuleDefinition.getModuleSetting(request, 'name') ?? request.name);
    }
    else {
      moduleDefinition = this._findInstanceModule(request);
    }
    if (!moduleDefinition) {
      throw new ModuleError(`Cannot resolve ${request}`);
    }
    moduleDefinition.getInstance();

    return moduleDefinition;
  }

  /**
   * Resolve a module instance from a requested input that may be a module name, instance, or function.
   * If the module was previously resolved, it will return the cached singleton instance.
   * Otherwise, if the module has a ModuleClass, it will be used to construct a new instance.
   *
   * @param {string|function|object} request
   * @returns {object|undefined|*}
   */
  resolve(request) {

    const moduleDefinition = this.resolveModule(request);

    return moduleDefinition?.instance;
  }

  _findInstanceModule(instance) {
    if (instance !== undefined) {
      for (let [moduleName, moduleDefinition] of this._modules) {
        //
        if (instance === moduleDefinition.instance) {
          return moduleDefinition;
        }
      }
    }
    return undefined;
  }

  get instanceModules() {
    let results = new Map();
    let visited = new Set();
    let main = new Map();

    // todo - Typed array fields aren't singletons, so we can't accurately determine dependencies by looking at
    //        the types alone.  Each field could technically have a different set of values!
    //        At present, we have the kind of weird result that all modules with typed array configurables
    //        share dependencies on the union of all values ever assigned to any of the fields.

    const visitType = typeName => {
      if (typeName.startsWith('[') && typeName.endsWith(']')) {
        typeName = `${typeName.substring(1, typeName.length - 1).trim()}-list`;
      }
      if (visited.has(typeName)) {
        return;
      }

      let type = this.configurator.types.getType(typeName);

      if (type?.typeOptions?.moduleManager?.dependencies) {
        for (let ref of type.typeOptions.moduleManager.dependencies) {
          visitType(ref);
        }
      }

      if (this._modules.has(typeName)) {
        let moduleDefinition = this._modules.get(typeName);
        visited.add(typeName);

        if (!moduleDefinition.instance) {
          return;
        }

        visitConfigurables(moduleDefinition.configurables);

        if (moduleDefinition.isMainModule) {
          main.set(typeName, moduleDefinition);  // save to ensure the main module is last
        }
        else {
          results.set(typeName, moduleDefinition);
        }
      }
      else if (this._provided.has(typeName)) {
        let providers = this._provided.get(typeName);

        for (let p of providers) {
          visitType(p);
        }
      }
    }

    const visitConfigurables = configurables => {
      for (let item of configurables) {
        if (item.child && item.configurables) {
          visitConfigurables(item.configurables);
        }
        else if (item.field) {
          visitType(item.type ?? 'string');
        }
      }
    }

    for (let [moduleName] of this._modules) {
      visitType(moduleName);
    }

    // there should only be one at most, but this might change in the future.
    main.forEach((moduleDefinition, moduleName) => {
      results.set(moduleName, moduleDefinition);
    })
    return results;
  }

  get instances() {
    return new Map([...this.instanceModules].map(([moduleName, moduleDefinition]) => [moduleName, moduleDefinition.instance]));
  }

  /**
   * ModuleManager as ConfigurationSource creates "default" assignments for all known
   * module types found associated with schema fields.
   *
   *
   * @param {Configurator} configurator
   * @param {object} context - collection of source-specific fields (argv, env, etc.)
   * @param {object} [options]
   * @returns {Promise<Object>} Parsed configuration object
   */
  async load(configurator, context, options) {

    const fieldPaths = configurator.schema.getAllFieldPaths();
    const fieldValues = new Map();

    for (let [path, field] of fieldPaths) {
      let typeName = field.type;

      let type = configurator.types.getType(typeName);
      if (!type) {
        continue;
      }
      if (type.typeOptions.moduleManager?.type === 'module' && this._modules.has(typeName)) {
        fieldValues.set(path, typeName);
      }
      else if (type.typeOptions.moduleManager?.type === 'resolver') {
        fieldValues.set(path, typeName);
      }
      else if (type.typeOptions.moduleManager?.type === 'provided') {
        const providers = this._provided.get(typeName);
        if (providers && providers.size === 1) {
          // special case a default assignment if there is exactly one provider for this type
          const [providerName] = providers;
          fieldValues.set(path, providerName);
        }
      }
      else if (type.typeOptions.moduleManager?.type === 'constant') {
        fieldValues.set(path, true);
      }
    }
    return fieldValues;
  }


  async callWithTimeout(moduleName, methodName, options) {
    const instance = this.resolve(moduleName);

    let instanceFunction = instance[methodName];

    if (!instanceFunction) {
      return;
    }

    const description = {}.toString.call(instanceFunction);
    if (description !== "[object Function]" && description !== "[object AsyncFunction]") {
      throw new Error(`${methodName} is not a function`)
    }

    const cancelTimeout = new AbortController();
    const cancelTask = new AbortController();
    const timeoutMillis = options?.timeoutMillis || this.lifecycleTimeoutMillis;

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

  async invokeLifecycleMethod(methodName, options) {

    /** @type(Set<Promise<void>>) */
    const inProgress = new Set();

    for (const [moduleName, moduleDefinition] of this.instanceModules) {
      if (!moduleDefinition.lifecycle) {
        continue;
      }
      let preferredMethodName = moduleDefinition._getLifecycleMethodName(methodName);
      const p = this.callWithTimeout(moduleName, preferredMethodName, options);

      inProgress.add(p);
      p.finally(() => { inProgress.delete(p)})
    }
    // todo - think about this, it's kind of weird.
    while (inProgress.size > 0) {
      await Promise.all(inProgress.values());
    }
  }

  async invokeMainMethod(methodName, options) {
    const args = options?.args ?? [];

    // note - direct iterator filter requires node 22, so we use Array.from to allow us to support node 20
    const instances = Array.from(this.instances.values()).filter(instance => typeof instance[methodName] === 'function');
    const promises = Array.from(instances.map(instance => instance[methodName].apply(instance, ...args)));
    if (promises.length === 0) {
      return;
    }

    promises.push(new Promise(resolve => {
      this.abortController.signal.addEventListener('abort', resolve, {once: true});
    }));

    return Promise.race(promises);
  }

  async initModules(config, reload) {

    for (const [moduleName, moduleDefinition] of this.instanceModules) {
      if (!moduleDefinition.lifecycle) {
        continue;
      }

      if (reload && !moduleDefinition.reload) {
        continue;
      }

      let moduleConfig = deepValue(config, moduleDefinition.schema.path);

//      let moduleConfig = config[toCamelCase(moduleName)] ?? {};

      if (moduleDefinition.inject) {
        deepMerge(moduleDefinition.instance, moduleConfig)
      }

      let configArgument = (moduleDefinition.config === 'full')? config : moduleConfig;

      const methodName = moduleDefinition.lifecycleInit;

      await this.callWithTimeout(moduleName, methodName, {args: [configArgument], timeoutMillis: this.lifecycleTimeoutMillis});
    }
  }

  async configure(context) {
    const mainModule = this.getMainModule();
    if (mainModule) {
      // should we require that a main module is registered?
      this.resolve(mainModule.name);
    }

    let configureContext = {appName: mainModule?.name ?? 'app', ...context};
    return await this.configurator.configure(configureContext, true);
  }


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

