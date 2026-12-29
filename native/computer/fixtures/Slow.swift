let far = [0, 1, 2].map { x in [0, 1].map { y in -x * 2 + y * 3 } }.flatMap { $0 }.max()! + 1
