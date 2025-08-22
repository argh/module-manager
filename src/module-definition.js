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
 * @property {array|"auto"} [configurables] - Declarative configurables
 * @property {boolean} [inject] - True if this module requests configuration injection.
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
    this.references = options.references ?? this._getModuleSetting('references') ?? [];
    this.selections = options.selections ?? this._getModuleSetting('selections') ?? [];

    if (options.configurables === 'auto' || this._getModuleSetting('configurables') === 'auto') {
      this.configurables = this._guessModuleConfigurables() ?? [];
    }
    else {
      this.configurables = options.configurables ?? this._getModuleConfigurables() ?? [];
    }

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

  _guessModuleConfigurables() {

    const fields = [];
    const processedFields = new Set();

    // Helper function to parse class source for field declarations and assignments
    function parseClassFields(classSource) {
      const fieldAssignments = [];

      // Parse class field declarations (class Test { foo = "hi"; bar = 123; })
      const classFieldRegex = /^\s*(\w+)\s*=\s*([^;,\n}]+)/gm;
      let match;

      while ((match = classFieldRegex.exec(classSource)) !== null) {
        const fieldName = match[1];
        const valueStr = match[2].trim();

        // Skip if it's a private field (starts with underscore or #)
        if (fieldName.startsWith('_') || fieldName.startsWith('#')) {
          continue;
        }

        // Skip constructor, methods, getters, setters
        if (fieldName === 'constructor' ||
            classSource.includes(`${fieldName}(`) ||
            classSource.includes(`get ${fieldName}`) ||
            classSource.includes(`set ${fieldName}`)) {
          continue;
        }

        const type = determineTypeFromValue(valueStr);
        fieldAssignments.push({field: fieldName, type});
      }

      return fieldAssignments;
    }

    // Helper function to parse constructor source for field assignments
    function parseConstructorFields(constructorSource) {
      const fieldAssignments = [];

      // Match this.field = value patterns
      const assignmentRegex = /this\.(\w+)\s*=\s*([^;,\n}]+)/g;
      let match;

      while ((match = assignmentRegex.exec(constructorSource)) !== null) {
        const fieldName = match[1];
        const valueStr = match[2].trim();

        // Skip if it's a private field (starts with underscore)
        if (fieldName.startsWith('_')) {
          continue;
        }

        const type = determineTypeFromValue(valueStr);
        fieldAssignments.push({field: fieldName, type});
      }

      return fieldAssignments;
    }

    // Helper function to determine type from assignment value string
    function determineTypeFromValue(valueStr) {
      if (valueStr === 'null' || valueStr === 'undefined') {
        return null;
      }
      else if (valueStr === 'true' || valueStr === 'false') {
        return 'boolean';
      }
      else if (/^['"`].*['"`]$/.test(valueStr)) {
        return 'string';
      }
      else if (/^-?\d+(\.\d+)?$/.test(valueStr)) {
        return 'number';
      }
      else if (valueStr === '[]') {
        return 'array';
      }
      else if (valueStr === '{}') {
        return 'object';
      }
      else if (valueStr.includes('new Date')) {
        return 'date';
      }
      else if (valueStr.includes('new Array') || valueStr.includes('Array(')) {
        return 'array';
      }
      else if (valueStr.includes('new Object') || valueStr.includes('Object(')) {
        return 'object';
      }
      return null;
    }

    // Helper function to check if a field is writable
    function isWritableField(obj, fieldName) {
      const descriptor = Object.getOwnPropertyDescriptor(obj, fieldName);
      if (!descriptor) {
        return true;
      } // Default behavior for regular properties

      // Check if it's a setter-only property or has a setter
      if (descriptor.set && !descriptor.get) {
        return true;
      }
      if (descriptor.set && descriptor.get) {
        return true;
      }

      // Check if it's a regular writable property
      return descriptor.writable !== false;
    }

    // Process the class hierarchy
    let currentClass = this.ModuleClass;

    while (currentClass && currentClass.name) {
      try {
        const classSource = currentClass.toString();

        // Parse class field declarations (e.g., class Test { foo = "hi" })
        const classFields = parseClassFields(classSource);

        // Parse constructor assignments (e.g., this.bar = "hello")
        const constructorFields = parseConstructorFields(classSource);

        // Combine all fields from this class level
        const allFields = [...classFields, ...constructorFields];

        // Add fields from this level of the hierarchy
        allFields.forEach(({field, type}) => {
          if (!processedFields.has(field)) {
            processedFields.add(field);

            // Check if the field is writable by examining prototype
            const isWritable = isWritableField(currentClass.prototype, field);

            if (isWritable) {
              const fieldObj = {field};
              if (type) {
                fieldObj.type = type;
              }
              fields.push(fieldObj);
            }
          }
        });

        // Check for getter/setter pairs on prototype
        const prototypeProps = Object.getOwnPropertyNames(currentClass.prototype);
        prototypeProps.forEach(prop => {
          if (prop === 'constructor' || prop.startsWith('_') || processedFields.has(prop)) {
            return;
          }

          const descriptor = Object.getOwnPropertyDescriptor(currentClass.prototype, prop);
          if (descriptor && descriptor.set) {
            processedFields.add(prop);

            // Try to infer type from getter if available
            let type = null;
            if (descriptor.get) {
              try {
                const getterSource = descriptor.get.toString();
                // Simple pattern matching for return statements
                if (getterSource.includes('return ""') || getterSource.includes("return ''")) {
                  type = 'string';
                }
                else if (getterSource.includes('return 0') || getterSource.includes('return 1')) {
                  type = 'number';
                }
                else if (getterSource.includes('return true') || getterSource.includes('return false')) {
                  type = 'boolean';
                }
                else if (getterSource.includes('return []')) {
                  type = 'array';
                }
                else if (getterSource.includes('return {}')) {
                  type = 'object';
                }
              }
              catch (e) {
                // Ignore parsing errors
              }
            }

            const fieldObj = {field: prop};
            if (type) {
              fieldObj.type = type;
            }
            fields.push(fieldObj);
          }
        });

      }
      catch (error) {
        // Skip this class if we can't analyze it
        console.warn(`Could not analyze class ${currentClass.name}:`, error.message);
      }

      // Move up the prototype chain
      currentClass = Object.getPrototypeOf(currentClass);
    }

    return fields;
  }
}