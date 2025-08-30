//import { ModuleManager} from '@versionzero/module-manager';
import { ModuleManager } from '../src/module-manager.js';
import crypto from 'crypto';

// Simple command selector example
//
// This example demonstrates using selectors to enable user-friendly command-line parsing.
//
// The "encrypt" and "decrypt" commands are implemented by the Encrypt and Decrypt modules.
// The implementation classes share a base class that provides some common module settings
// and defines the expected interface (a simple "execute" method).

class CryptoCommand {
  static moduleInfo = {
    provides: 'Command',
    configurables: [
      {field: 'key', type: 'string', required: true},
      {field: 'encoding', inherit: true, required: true}
    ]
  }
  execute() { throw new Error('not implemented')}
}

class Encrypt extends CryptoCommand {
  static moduleConfigurables = [
    {field: 'text', type: 'string', required: true, general: true, description: 'text to encrypt', valueDescription: 'string-to-encrypt'}
  ]
  execute() {
    const iv = crypto.randomBytes(12);
    const keyBuffer = crypto.scryptSync(this.key, 'salt', 32);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyBuffer, iv);
    const encrypted = cipher.update(this.text, 'utf8', this.encoding) + cipher.final(this.encoding);
    const tag = cipher.getAuthTag();
    console.log(`Encrypted "${this.text}": ${iv.toString(this.encoding)}:${encrypted}:${tag.toString(this.encoding)}`);
  }
}

class Decrypt extends CryptoCommand {
  static moduleConfigurables = [
    {field: 'data', type: 'string', required: true, general: true, description: 'data to decrypt', valueDescription: 'encrypted-string'}
  ]
  execute() {
    const [ivHex, encryptedHex, tagHex] = this.data.split(':');
    const keyBuffer = crypto.scryptSync(this.key, 'salt', 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuffer, Buffer.from(ivHex, this.encoding));
    decipher.setAuthTag(Buffer.from(tagHex, this.encoding));
    const decrypted = decipher.update(encryptedHex, this.encoding, 'utf8') + decipher.final('utf8');
    console.log(`Decrypted text: ${decrypted}`);
  }
}

// This application module defines several fields, but the most important one for this example is the "command" field,
// which is marked as a selector.
//
// Like general fields, selectors are parsed on the command line as bare arguments without any hyphens.  Unlike general
// fields, all subsequent command line options are scoped to the module that they select.
//
// We are injecting the internal "Configurator" so that we can leverage its configuration formatting capabilities
// and demonstrate what a populated configuration file might look like for this app.

class SecretApp {
  static moduleInfo = {
    name: 'secret',
    configurables: [
      {field: 'configurator', type: 'Configurator', internal: true, description: 'configurator instance for debugging'},
      {field: 'debug', type: 'boolean', hidden: true, description: 'enable hidden debug mode' },
      {field: 'encoding', type: 'string', default: 'hex', validator: {$in: ['hex', 'base64']}, description: 'encoding to use for data', advanced: true},
      {field: 'command', type: 'Command', selector: true, required: true}],
    selections: [
      Encrypt,                                                           // short form uses defaults
      { selector: 'command', 'selection': 'decrypt', module: Decrypt }   // long form lets you override
    ],
    inject: true,  // we have an init(), but still want automatic injection
    config: 'full' // request the full configuration rather than the module-specific configuration
  }
  command;

  // We're implementing init() just to intercept and display the configuration.

  init(config) {
    if (this.debug) {
      // Note that even though the configuration has been populated with actual module instances,
      // the format() method outputs their original "input" name as if it were an assigned value
      // specified in a config file to be loaded with --config.
      //
      // See other examples for how to use --dump to accomplish the same thing.
      // (Format normally omits defaults and "internal" fields, but you can pass true as the
      // second argument to get them included.)

      console.log(`Configuration data: ${this.configurator.format(config /*, true */)}`)
    }
  }
  main() {

    // Selector Commands are an illusion for user-friendly command-line parsing.
    //
    // There is no built-in imperative "run this command" functionality.  Instead, we're
    // just saying "create an instance of the user-selected module that implements my command
    // interface".  Then, the application module delegates execution to that instance:

    this.command.execute();
  }
}

try {
  await new ModuleManager()
    .register(SecretApp)
    .run({
      // comment out these context properties to use the actual environment and command line
      env: {'SECRET_ENCODING': 'base64'},
      //argv: ['encrypt', '--key', 'password123', 'hello world'],
      argv: ['decrypt', '--key', 'password123', '6bsh4mEfXQy7ExX/:05V6UisWjDV2p1A=:vF/xRxjxBX10YXt5YPkaDA=='],
      overrides: {secret: {debug: true}}
    });
}
catch (error) {
  console.error(`${error.name}: ${error.message}`);
  process.exit(1);
}
