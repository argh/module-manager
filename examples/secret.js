import { ModuleManager} from '@versionzero/module-manager';
import { Schema } from '@versionzero/configurator';
import crypto from 'crypto';

const s = Schema.create;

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
    schema: s()
      .property('key', s('string').required())
      .property('encoding', Schema.inherit().required())
  }
  execute() { throw new Error('not implemented')}
}

class Encrypt extends CryptoCommand {
  static moduleSchema = s().selection().property('text',
    s('string').required().meta('general').meta('description', 'text to encrypt').meta('valueDescription', 'string-to-encrypt'))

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
  static moduleSchema = s().selection().property('data',
    s('string').required().meta('general').meta('description', 'data to decrypt').meta('valueDescription', 'encrypted-string'))

  execute() {
    const [ivHex, encryptedHex, tagHex] = this.data.split(':');
    const keyBuffer = crypto.scryptSync(this.key, 'salt', 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuffer, Buffer.from(ivHex, this.encoding));
    decipher.setAuthTag(Buffer.from(tagHex, this.encoding));
    const decrypted = decipher.update(encryptedHex, this.encoding, 'utf8') + decipher.final('utf8');
    console.log(`Decrypted text: ${decrypted}`);
  }
}

// This application module defines several properties, but the most important one for this example is the "command" property,
// which is marked as a selector.
//
// Like general properties, selectors are parsed on the command line as bare arguments without any hyphens.  Unlike general
// properties, all subsequent command line options are scoped to the module that they select.
//
// We are injecting the compiled schema so that we can leverage its configuration formatting capabilities
// and demonstrate what a populated configuration file might look like for this app.

class SecretApp {
  static moduleInfo = {
    name: 'secret',
    schema: s()
      .property('encoding', s('string').default('hex').values(['hex', 'base64']).meta('description', 'encoding to use for data').meta('advanced'))
      .property('command', s('Command').selector().required()),
    definitions: [
      { ModuleClass: Encrypt, relative: true },
      { ModuleClass: Decrypt, relative: true }
    ]
  }
  command;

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
      argv: ['decrypt', '--key', 'password123', '6bsh4mEfXQy7ExX/:05V6UisWjDV2p1A=:vF/xRxjxBX10YXt5YPkaDA==', /*'--dump=-'*/]
    });
}
catch (error) {
  console.error(`${error.name}: ${error.message}`);
  process.exit(1);
}
