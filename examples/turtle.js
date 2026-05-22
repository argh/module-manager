import { ModuleManager } from '@versionzero/module-manager';
import { Configurator, Schema, EMPTY } from '@versionzero/configurator';

const s = Schema.create;
const l = Schema.literal;

// ASCII Turtle Graphics
//
// This is a demo of combining modules with custom transformers to handle
// arrays of complex objects as configuration data.
//
// ModuleManager focuses on the core singletons that make up your application,
// but there are still often data structures that need to be populated with
// non-singleton instances.
//
// (Parsing lists of arbitrary objects via the command line or environment
// variables introduces more confusion than it is worth, so we'll stick with
// config files.)
//
// Two different approaches are implemented:
//
// 1. a command factory (commandFactorySchema)
//    - the commands are opaque to the system, and a single transformer uses a factory construction pattern
//      passes a config object to the appropriate class constructor based on the type property
//    - (the static schema on each command is not used in this case)
// 2. unions (commandUnionSchema)
//    - all the commands are associated with a static schema defining their configurable properties
//    - these schemas are augmented with the type (a literal) and a transformer/serializer
//    - the system discriminates the union automatically (the type field has unique values for all commands)
//
// You can swap approaches by changing the commented out code below.  They both produce the same result, but
// they get there in very different ways!


// Base command interface
class TurtleCommand {
  constructor(type) {
    this.type = type;
  }
  execute(turtle) {
    throw new Error('execute method must be implemented');
  }
}

// Command implementations
class PenDownCommand extends TurtleCommand {
  constructor(config) {
    super('penDown');
    this.char = config?.char || '*';
  }

  execute(turtle) {
    turtle.penDown = true;
    turtle.currentChar = this.char;
    turtle.canvas.setChar(turtle.x, turtle.y, turtle.currentChar);

    console.log(`🐢 Pen down with character '${this.char}'`);
  }

  static schema = s()
    .property('type', l('penDown'))
    .property('char', s('string').default('*').validator({$length:{exact:1}}))
    .transformer(c => new PenDownCommand(c))
}

class PenUpCommand extends TurtleCommand {
  constructor(config) {
    super('penUp');
  }
  execute(turtle) {
    turtle.penDown = false;
    console.log('🐢 Pen up');
  }

  static schema = s()
    .property('type', l('penUp'))
    .transformer(c => new PenUpCommand(c))
}

class MoveCommand extends TurtleCommand {
  constructor(config) {
    super('move');
    this.steps = config?.steps || 1;
  }

  execute(turtle) {
    const startX = turtle.x;
    const startY = turtle.y;

    if (turtle.penDown) {
      turtle.canvas.setChar(turtle.x, turtle.y, turtle.currentChar);
    }

    for (let i = 0; i < this.steps; i++) {
      // Move based on direction
      switch (turtle.direction) {
        case 0: turtle.y--; break; // North
        case 1: turtle.x++; break; // East
        case 2: turtle.y++; break; // South
        case 3: turtle.x--; break; // West
      }

      // Keep within bounds
      turtle.x = Math.max(0, Math.min(turtle.canvas.width - 1, turtle.x));
      turtle.y = Math.max(0, Math.min(turtle.canvas.height - 1, turtle.y));

      if (turtle.penDown) {
        turtle.canvas.setChar(turtle.x, turtle.y, turtle.currentChar);
      }

    }
    console.log(`🐢 Moved ${this.steps} steps from (${startX},${startY}) to (${turtle.x},${turtle.y}) facing ${turtle.getDirectionName()}`);
  }

  static schema = s()
    .property('steps', s('number').default(1).validator({$range: {min: 0}}))
}

class TurnCommand extends TurtleCommand {
  constructor(config) {
    super('turn');
    this.direction = config?.direction;
  }

  execute(turtle) {
    const oldDirection = turtle.getDirectionName();
    if (this.direction === 'right') {
      turtle.direction = (turtle.direction + 1) % 4;
    } else if (this.direction === 'left') {
      turtle.direction = (turtle.direction + 3) % 4;
    }
    console.log(`🐢 Turned ${this.direction}: ${oldDirection} → ${turtle.getDirectionName()}`);
  }

  static schema = s()
    .property('direction', s('string').values(['left', 'right']))
}

class SetCharCommand extends TurtleCommand {
  constructor(config) {
    super('setChar');
    this.char = config?.char || '*';
  }

  execute(turtle) {
    const oldChar = turtle.currentChar;
    turtle.currentChar = this.char;
    console.log(`🐢 Changed character: '${oldChar}' → '${this.char}'`);
  }

  static schema = s()
    .property('char', s('string').default('*').validator({$length:{exact:1}}))
}

class JumpCommand extends TurtleCommand {
  constructor(config) {
    super('jump');
    this.x = config?.x ?? 0;
    this.y = config?.y ?? 0;
  }

  execute(turtle) {
    const oldX = turtle.x;
    const oldY = turtle.y;
    turtle.x = Math.max(0, Math.min(turtle.canvas.width - 1, this.x));
    turtle.y = Math.max(0, Math.min(turtle.canvas.height - 1, this.y));

    if (turtle.penDown) {
      turtle.canvas.setChar(turtle.x, turtle.y, turtle.currentChar);
    }

    console.log(`🐢 Jumped from (${oldX},${oldY}) to (${turtle.x},${turtle.y})`);
  }
  static schema = s()
    .property('x', s('number').default(0).validator('$integer'))
    .property('y', s('number').default(0).validator('$integer'))
}

class FaceCommand extends TurtleCommand {
  constructor(config) {
    super('face');
    this.direction = config?.direction;
  }

  execute(turtle) {
    const directions = { north: 0, east: 1, south: 2, west: 3 };
    const oldDirection = turtle.getDirectionName();
    if (directions[this.direction] !== undefined) {
      turtle.direction = directions[this.direction];
      console.log(`🐢 Turned to face ${this.direction} (was facing ${oldDirection})`);
    }
  }
  static schema = s()
    .transformer((v,t,l,o) => {
      return v;
    })
    .property('direction', s('string')
      .normalizer((v, t, l, o) => {
        return v;
      })
      .transformer((v, t, l, o) => {
        return v;
      })
      .values(['north', 'east', 'south', 'west']))
}

////// APPROACH 1

function commandUnionSchema() {
  const commands = {
    penDown: PenDownCommand,
    penUp: PenUpCommand,
    move: MoveCommand,
    turn: TurnCommand,
    setChar: SetCharCommand,
    jump: JumpCommand,
    face: FaceCommand
  }

  const commandUnion = s('object')
  for (const [commandName, CommandClass] of Object.entries(commands)) {
    commandUnion.unionSchema(commandName,
      s(CommandClass.schema)                   // we're creating a new schema that extends the command schema
        .property('type', l(commandName))      // unique val props get hoisted to the union for use as a discriminator
        .transformer(() => new CommandClass()) // non-opaque objects with child properties get initialized incrementally
    );
  }

  return commandUnion;
}

////// APPROACH 2

// Command factory
class TurtleCommandFactory {
  static create(config) {
    switch (config.type) {
      case 'penDown': return new PenDownCommand(config);
      case 'penUp': return new PenUpCommand(config);
      case 'move': return new MoveCommand(config);
      case 'turn': return new TurnCommand(config);
      case 'setChar': return new SetCharCommand(config);
      case 'jump': return new JumpCommand(config);
      case 'face': return new FaceCommand(config);
      default:
        throw new Error(`Unknown turtle command type: ${config.type}`);
    }
  }
}

/**
 * In this approach, we'll use a factory to transform an object containing a command
 * into a concrete type.  Note that this approach does not make use of child schemas,
 * so the command object is treated as an opaque value.
 *
 * @returns {Schema}
 */
function commandFactorySchema()
{
  return s('object')  // object schema with no child properties!
    .transformer(value => TurtleCommandFactory.create(value))
}

////// END ALTERNATE APPROACHES


// Canvas class
class ASCIICanvas {
  static moduleInfo = {
    name: 'Canvas',
    schema: s()
      .property('width', s('number')
        .default(60)
        .meta('description', 'canvas width'))
      .property('height', s('number')
        .default(25)
        .meta('description', 'canvas height'))
  }

  constructor() {
    this.width = 60;
    this.height = 25;
    this.clear();
  }

  init(config) {
    this.width = config.width;
    this.height = config.height;
    this.clear();
  }

  setChar(x, y, char) {
    if (x >= 0 && x < this.width && y >= 0 && y < this.height) {
      this.grid[y][x] = char;
    }
  }

  clear() {
    this.grid = Array(this.height).fill().map(() => Array(this.width).fill(' '));
  }

  render() {
    const border = '═'.repeat(this.width);
    const lines = [`╔${border}╗`];

    this.grid.forEach(row => {
      lines.push(`║${row.join('')}║`);
    });

    lines.push(`╚${border}╝`);
    return lines.join('\n');
  }

  renderWithStats(turtle) {
    const canvas = this.render();
    const stats = [
      `Position: (${turtle.x}, ${turtle.y})`,
      `Direction: ${turtle.getDirectionName()}`,
      `Pen: ${turtle.penDown ? 'Down' : 'Up'}`,
      `Character: '${turtle.currentChar}'`
    ];

    return `${canvas}\n\n📊 Turtle Status: ${stats.join(' | ')}`;
  }
}

// Turtle module
//
// The array of TurtleCommands is configurable, but hidden from the command line help
// as that isn't a friendly way to specify it.  Instead, we'll focus on using config
// files to hold turtle "programs".
//
class Turtle {
  static moduleInfo = {
    name: 'turtle',
    schema: s()
      .property('canvas', s('Canvas'))   // module references are internal/hidden
      .property('commands', s('array')
        .required()
        .meta('hidden')
        .property('*', commandUnionSchema()))     // approach 1
//      .property('*', commandFactorySchema()))   // approach 2 (try swapping the comment to the other line)


      .property('frameInterval', s('number')
        .default(100)
        .validator({$range: {min: 1, max: 1000}})
        .meta('description', 'time between frames (ms)')
        .meta('advanced'))
  }


  constructor() {
    this.x = 0;
    this.y = 0;
    this.canvas = null;
    this.commands = [];
  }

  getDirectionName() {
    const names = ['North', 'East', 'South', 'West'];
    return names[this.direction];
  }

  start() {
    this.x = Math.floor(this.canvas.width / 2);
    this.y = Math.floor(this.canvas.height / 2);
    this.direction = 0; // 0=North, 1=East, 2=South, 3=West
    this.penDown = false;
    this.currentChar = '*';
  }

  async main() {
    console.log('🚀 Starting ASCII Turtle Graphics...\n');

    console.log(`📋 Initial state:`);
    console.log(`   Canvas: ${this.canvas.width}×${this.canvas.height}`);
    console.log(`   Turtle at (${this.x}, ${this.y}) facing ${this.getDirectionName()}\n`);

    console.log(`⚡ Executing ${this.commands.length} commands:\n`);

    // Execute all commands with step-by-step logging

    for (let i = 0; i < this.commands.length; i++) {
      const command = this.commands[i];
      console.clear(); // Clear screen
      console.log(`Step ${i + 1}/${this.commands.length}:`);
      command.execute(this);
      console.log(this.canvas.renderWithStats(this));

      if (i < this.commands.length - 1) {
        await new Promise(resolve => setTimeout(resolve, this.frameInterval));
      }
    }
    console.clear();
    console.log('🎨 Final Result:\n');
    console.log(this.canvas.renderWithStats(this));
    console.log('\n✨ Execution complete!\n');
  }
}


try {
  // create a custom config schema with a different description...
  const schema = s().property('config',
    Configurator.createConfigSchema().meta('description', 'load turtle program from config file'));

  const configurator = new Configurator({schema});
  const moduleManager = new ModuleManager({configurator});


  const context = (process.env.MODULE_MANAGER_TEST === 'true')?
    {
      // example for unit testing...
      argv: ['--config=examples/turtle-commands/maze.json' /*,'--help=advanced'*/  /*,'--dump=-'*/],
      overrides: { turtle: { frameInterval: 1 } } // to speed up unit tests
    } : {}



  await moduleManager
    .register(ASCIICanvas)
    .register(Turtle)
    .run(context);
}
catch (error) {
  console.error(`${error.name}: ${error.message}`);
  process.exit(1);
}
