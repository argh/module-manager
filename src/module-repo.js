import { Module } from './module.js';
import { ModuleReference } from './module-reference.js';

import { ModuleError } from './module-error.js';
import { Configurator, Schema } from '@versionzero/configurator';
import { toCamelCase, toPascalCase } from '@versionzero/configurator/helpers';

/** @import {ModuleOptions, ModuleConstructable} from './types.js' */

export class ModuleRepo {

  /** @type {Map<string, Module>} - storage for modules.  Keys are pascal-cased names. */
  #modules = new Map();

  /** @type {Map<string, ModuleReference>} - storage for module references, keyed by pascal-cased names*/
  #references = new Map();

  /** @type {Configurator} - configurator we wrap */
  #configurator;

  /**
   * @param {Configurator} configurator
   */
  constructor(configurator) {
    this.#configurator = configurator;

    if (!(configurator?.schema instanceof Schema)) {
      throw new ModuleError(`Cannot use a Configurator with a precompiled schema!`);
    }
  }

  get configurator() {
    return this.#configurator;
  }

  get schema() {
    if (! (this.#configurator.schema instanceof Schema)) {
      throw new ModuleError(`Cannot use a Configurator with a precompiled schema!`);
    }
    return this.#configurator.schema;
  }

  get schemaResolver() {
    return this.#configurator.resolver;
  }

  /**
   * Get a module definition.
   * Public, but rarely needed.
   * @param {string|ModuleConstructable} moduleRequest
   * @returns {Module|undefined}
   */
  getModule(moduleRequest) {
    const moduleName = (typeof moduleRequest === 'string')? moduleRequest : Module.getModuleName(moduleRequest);

    if (typeof moduleName === 'string') {
      return this.#modules.get(toPascalCase(moduleName));
    }
    else {
      throw new ModuleError(`Unable to get module from "${moduleRequest}"`);
    }
  }

  /**
   * Get the module definition to use as the entry point for "run".
   * At the moment, there can only be one main module, but this may change
   * in the future (elsewhere in the code, it allows for multiple.)
   * (Public, but rarely needed.)
   * @returns {Module|undefined}
   */
  getMainModule() {
    return this.#modules.values().find(module => module.isMainModule);
  }

  /**
   * Given an instance, find the module that manages it (if any)
   * @param {!any} instance
   * @returns {Module|undefined}
   */
  findInstanceModule(instance) {
    return this.#modules.values().find(module => module.instance === instance);
  }


  /**
   * Check if the named ModuleReference already exists.
   *
   * @param {string|ModuleConstructable} referenceRequest
   * @returns {boolean}
   */
  hasReference(referenceRequest) {
    const referenceName = (typeof referenceRequest === 'string')? referenceRequest : Module.getModuleName(referenceRequest);

    if (typeof referenceName === 'string') {
      return this.#references.has(referenceName);
    }
    throw new ModuleError(`Unable to check "${referenceRequest}" reference`);
  }

  /**
   * Get the named ModuleReference.
   *
   * @param {string|ModuleConstructable} referenceRequest
   * @return {ModuleReference|undefined}
   */
  getReference(referenceRequest) {
    const referenceName = (typeof referenceRequest === 'string')? referenceRequest : Module.getModuleName(referenceRequest);

    if (typeof referenceName === 'string') {
      return this.#references.get(referenceName);
    }
    throw new ModuleError(`Unable to get "${referenceRequest}" reference`);
  }

  /**
   * Get or create a ModuleReference.
   *
   * (Use `hasReference` if you want to check for existence in order to prevent
   * accidentally creating what you want to just inquire about!)
   *
   * @param {string|ModuleConstructable} referenceRequest
   * @param {object} [options]
   * @returns {ModuleReference}
   */
  reference(referenceRequest, options) {
    const referenceName = (typeof referenceRequest === 'string')? referenceRequest : Module.getModuleName(referenceRequest);

    if (typeof referenceName !== 'string') {
      throw new ModuleError(`Unable to get "${referenceRequest}" reference`);
    }

    if (!this.#references.has(referenceName)) {
      const reference = new ModuleReference(referenceName, this, options);
      this.schemaResolver.registerSchema(referenceName, reference.schema)
      this.#references.set(referenceName, reference);
      if (typeof referenceRequest !== 'string') {
        reference.AbstractModuleClass = referenceRequest;
      }
    }
    // @ts-ignore you donut
    return this.#references.get(referenceName);
  }

  /**
   * @param {Module} module
   * @param {ModuleOptions} [options] - Optional module properties
   * @returns {this}
   */
  register(module, options) {

    // TODO - move to allowing any sort of "constructible factory"
    /*
        function isConstructible(fn) {
          if (typeof fn !== 'function') return false;

          try {
            Reflect.construct(Function, [], fn);
            return true;
          } catch {
            return false;
          }
        }
     */

    const moduleName = module.name;

    if (this.#modules.has(moduleName)) {
      const existingModule = this.#modules.get(moduleName);
      if (existingModule === module || existingModule?.ModuleClass === module.ModuleClass) {
        // note that we're optimistically not checking other properties
        return this;
      }
      throw new ModuleError(`Module "${moduleName}" already registered with a different ModuleClass`);
    }
    const existingMainModule = this.getMainModule();

    if (module.isMainModule && existingMainModule) {
      // todo - consider allowing multiple "main" modules; currently tricky as we use the main module for the app name
      throw new ModuleError(`Cannot register "${moduleName}", a main module "${existingMainModule.name}" is already registered`);
    }

    // Define the main schema for the module that is used for configuration
    const parentSchema = options?.parentSchema ?? this.schema;
    parentSchema.deep();
    parentSchema.property(toCamelCase(moduleName), module.schema);  // idea: what if a module could be a repo, rather than just the schema being the nesting?

    this.reference(moduleName).addProvider(module);
    this.#modules.set(moduleName, module);

    for (const provided of module.provides) {
      const providedReference = this.reference(provided);
      providedReference.addProvider(module);
    }

    this.#registerInternalModules(module);
    return this;
  }

  /**
   *
   * @param {Module} module
   */
  #registerInternalModules(module) {
    if (!Array.isArray(module.register)) {
      return;
    }
    for (const def of module.register) {
      if (typeof def === 'function') {
        const moduleDefinition = Module.define(def);
        this.register(moduleDefinition);
      }
      else if (typeof def === 'object' && def.ModuleClass) {
        const {ModuleClass, ...options} = {...def};
        const moduleDefinition = Module.define(ModuleClass, options)
        this.register(moduleDefinition, {...options, parentSchema: def.relative? module.schema : undefined});
      }
      else {
        throw new ModuleError(`Module ${module.name} has unsupported inner module request for ${def}`);
      }
    }
  }

  /**
   * Return a list of all modules with instances, in dependency order (circular references cause indeterminate sequencing)
   * @returns {Module[]}
   */
  getInstantiatedModules() {

    /** @type {Set<Module>} */
    const seen = new Set();
    /** @type {Set<Module>} */
    const instanceModules = new Set();

    /**
     * @param {Module} module
     */
    const handleModule = (module) => {
      if (!module) {
        return;
      }
      if (seen.has(module)) {
        return;
      }
      seen.add(module);

      if (!module.instance) {
        return;
      }

      if (!module.compiledSchema) {
        return;
      }
      module.compiledSchema.visitSchema(schema => {
        const moduleName = schema.metadata['ModuleName'];

        if (!moduleName) {
          return;
        }

        const schemaModuleDefinition = this.#modules.get(moduleName) ?? this.#references.get(moduleName)?.module;

        if (schemaModuleDefinition) {
          handleModule(schemaModuleDefinition);
        }
      });
      instanceModules.add(module);
    }

    const modules = Array.from(this.#modules.values()).sort((a, b) => {
      if (a.isMainModule && !b.isMainModule) return 1;
      if (!a.isMainModule && b.isMainModule) return -1;
      return 0;
    })

    for (const moduleDefinition of modules) {
      handleModule(moduleDefinition);
    }
    return Array.from(instanceModules);
  }

  clear() {
    for (const module of this.#modules.values()) {
      module.clear();
    }
    for (const reference of this.#references.values()) {
      reference.clear();
    }
  }
}

