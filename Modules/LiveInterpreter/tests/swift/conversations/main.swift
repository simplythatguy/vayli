// Replays a conversations file (tests/conversations.ts, `--random` or `--random-both`) through the UtteranceTracker and
// prints how many conversations pass and the failures.
//   sh Modules/LiveInterpreter/tests/swift/conversations/run.sh <file.tsv> [--all]
import Foundation

let results = try replayConversations(path: CommandLine.arguments[1])
let failed = results.filter { !$0.failed.isEmpty }
for result in CommandLine.arguments.contains("--all") ? failed : Array(failed.prefix(30)) {
  print("\(result.name): lines \(result.failed.map { $0 + 1 }) \(result.failed.map { "want \(result.lines[$0].expected.debugDescription) got \(result.lines[$0].shown.debugDescription)" })")
}
print("\(results.count - failed.count) of \(results.count) pass")
