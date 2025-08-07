
import { ConfiguratorError } from '@versionzero/configurator'

export class ModuleError extends ConfiguratorError {}

export class TimeoutError extends ModuleError {
  constructor(message) {
    super(message);
    this.name = 'TimeoutError';
  }
}