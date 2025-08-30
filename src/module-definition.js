import { toCamelCase, toKebabCase, toPascalCase } from '@versionzero/configurator/utils';
import { ModuleError } from './module-error.js';

/**
 * @typedef {string|Function|{ModuleClass:Function, [options]:object}} ModuleReference
  */

/**
 * @typedef ModuleSelection
 * @property {string} selector
 * @property {string} selection
 * @property {ModuleClass|string} [module]
  */

/**
 * @typedef ModuleOptions
 * @property {string} name - Name of the module (will derive from ModuleClass if not set)
 * @property {Function} [ModuleClass] - class or factory function with static metadata
 * @property {object} [instance] - Resolved singleton instance associated with the module
 * @property {array} [configurables] - Declarative configurables
 * @property {boolean} [inject] - True if this module requests configuration injection.
 * @property {boolean} [reload] - True if this module supports hot reloading of configuration.
 * @property {boolean} [managed] - True if the module manager created the module instance (false if pre-instantiated)
 * @property {boolean} [isMain] - True if this module is the main module
 * @property {[ModuleReference]} [references] - Array of referenced modules (typically internal dependencies) to register
 * @property {[ModuleSelection]} [selections] - Array of module selections to register

 * @property {"full"|"module"} [config] - Set to "full" to pass the complete configuration to lifecycle methods.  The default is "module" to only pass the module-specific portion.

 * @property {string} [provides] - Service that this module provides; a resolver module will be created to find a matching provider - todo support multiple
 * @property {boolean} [lifecycle] - True if the module manager should call lifecycle methods on the instance.*
 * @property {string} [lifecycleInit] - Lifecycle method name override (defaults to "init")
 * @property {string} [lifecycleStart] - Lifecycle method name override (defaults to "start")
 * @property {string} [lifecycleMain] - etc...
 * @property {string} [lifecycleStop]
 * @property {string} [lifecycleTerminate]
 */
export class ModuleDefinition {
  /**
   * Construct a module.  Must provide a ModuleClass
   * @param {function} ModuleClass
   * @param {ModuleOptions} options
   */
  constructor(ModuleClass, options = {}) {
    this._ModuleClass = ModuleClass ?? options.ModuleClass;

    if (!this.ModuleClass) {
      throw new ModuleError('Module definitions require a ModuleClass');
    }
    if (typeof this.ModuleClass !== 'function') {
      throw new ModuleError('ModuleClass must be a constructor function');
    }
    this._name = toKebabCase(options.name ?? this._getModuleSetting('name') ?? this.ModuleClass.name)
    if (!this._name) {
      throw new ModuleError('Module definitions require a name');
    }
    this.instance = options.instance;
    this.managed = options.managed ?? this._getModuleSetting('managed') ?? !!options.instance;
    this.reload = options.reload ?? this._getModuleSetting('reload') ?? false;
    this.references = options.references ?? this._getModuleSetting('references') ?? [];
    this.selections = options.selections ?? this._getModuleSetting('selections') ?? [];
    this.configurables = options.configurables ?? this._getModuleConfigurables() ?? [];

    this.config = options.config ?? this._getModuleSetting('config') ?? 'module';
    //this.schema = options.schema;
    this.provides = toKebabCase(options.provides ?? this._getModuleSetting('provides'));

    this.lifecycle  = options.lifecycle ?? this._getModuleSetting('lifecycle') ?? true;
    this.lifecycleInit = options.lifecycleInit ?? this._getModuleSetting('lifecycleInit') ?? 'init';
    this.lifecycleStart = options.lifecycleStart ?? this._getModuleSetting('lifecycleStart')?? 'start';
    this.lifecycleMain = options.lifecycleMain ?? this._getModuleSetting('lifecycleMain') ?? 'main';
    this.lifecycleStop = options.lifecycleStop ?? this._getModuleSetting('lifecycleStop') ?? 'stop';
    this.lifecycleTerminate = options.lifecycleTerminate ?? this._getModuleSetting('lifecycleTerminate') ?? 'terminate';

    const hasMain = (typeof this.ModuleClass.prototype[this.lifecycleMain] === 'function');
    this.isMainModule = options.isMain ?? this._getModuleSetting('isMain') ?? hasMain;
    /** @type { boolean } */
    const needsInjection = this.configurables.length > 0 && typeof this.ModuleClass.prototype[this.lifecycleInit] !== 'function';

    this.inject = options.inject ?? this._getModuleSetting('inject') ?? needsInjection;
  }
  /** @type {string} */
  get name() {
    return this._name;
  }

  /** @type {Function} */
  get ModuleClass() {
    return this._ModuleClass;
  }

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

  static getModuleSetting(ModuleClass, setting) {
    let currentClass = ModuleClass;

    while (currentClass) {

      let directProperty = `module${toPascalCase(setting)}`;
      let moduleProperty = toCamelCase(setting);

      let settingValue = currentClass[directProperty] ?? currentClass.moduleInfo?.[moduleProperty];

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

  _getLifecycleMethodName(method) {
    const name = `lifecycle${toPascalCase(method)}`;
    return this[name] ?? method;
  }

  _getModuleSetting(setting) {
    return ModuleDefinition.getModuleSetting(this.ModuleClass, setting);
  }

  _getModuleConfigurables() {
    let currentClass = this.ModuleClass;

    let configurableMap = new Map();

    while (currentClass) {

      let classConfigurables = currentClass['moduleConfigurables'] ?? currentClass.moduleInfo?.['configurables'];

      if (classConfigurables && classConfigurables.length) {
        for (let configurable of classConfigurables.reverse()) {
          let key;
          if (configurable.field) {
            key = `field:${configurable.field}`;
          }
          else if (configurable.child) {
            key = `child:${configurable.child}`;
          }

          if (key) {
            if (configurable.type && (typeof configurable.type !== 'string')) {
              const name = ModuleDefinition.getModuleSetting(configurable.type, 'name') ?? configurable.type.name;
              if (name) {
                const ModuleClass = configurable.type;
                configurable.type = name;
                this.references.push(ModuleClass);
              }
              else {
                throw new ModuleError(`unable to determine module name for configurable ${configurable.type}`)
              }
            }

            if (!configurableMap.has(key)) {
              configurableMap.set(key, {...configurable});
            }
          }
        }
      }
      currentClass = Object.getPrototypeOf(currentClass);

      if (currentClass === Function.prototype || currentClass === null) {
        break;
      }
    }

    let configurables = [...configurableMap.values()];

    return configurables.length ? configurables.reverse() : undefined;
  }
}