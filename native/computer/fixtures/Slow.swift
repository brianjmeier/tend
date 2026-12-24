/// Takes Swift over a second to type-check, on purpose. The check has to refuse it.
let far = [0, 1, 2].map { x in [0, 1].map { y in -x * 2 + y * 3 } }.flatMap { $0 }.max()! + 1
