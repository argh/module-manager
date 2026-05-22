# Examples


| Example File                 | Description                                 |
|------------------------------|---------------------------------------------|
| `hello-world.js`             | start here                                  |
| `hello-world-advanced.js`    | demonstrates module providers               | 
| `hello-world-complicated.js` | a more complicated way to do the same thing |
| `lifecycle.js`               | managing module lifecycles                  |
| `secret.js`                  | basic command selectors                     |
| `zws.js`                     | hierarchical command selectors              |
| `turtle.js`                  | configuration with complex objects          |

Each example has hard-coded command-line options or environment variables, both
to demonstrate the possibilities, and to ensure that the example code is exercised
in automated testing.  Comment out the context properties passed to the "run()"
calls to use the actual environment and command line.

> [!NOTE]
> In order to simplify the example code, the examples might not declare or
> initialize their injected properties.  This isn't a good practice for
> real code, so write your classes to initialize properties with reasonable 
> default values!


