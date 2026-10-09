# Integration rebase — 2026-10-04

`git fetch origin main` found the two conversation continuation/correlation commits through `093d33f43`. The feature rebased successfully without conflicts or force push. `git range-diff` reports **30/30 patch-identical commits**. Final-source repository/gate/type/boundary/build runs use this rebased code, not the old integration baseline.

Earlier review documents retain their original inspected hashes. Their current equivalents are:

| Earlier hash | Current hash | Change |
| --- | --- | --- |
| c9de8c9b2 | dee141e48 | finite PR lane model |
| 90854900d | 83b8b963d | research ticket outcome |
| 7bc51568c | 49f207e26 | research findings |
| 52fea7314 | 8b5b8e06d | four-variant comparison |
| 7911fa4bc | 6eb10198b | rollout plan |
| d110ff6df | b1956b95d | pure engine and receipts |
| 112bd67f4 | 1707fc1e8 | Day and Workers policies |
| c1d10676e | 66c3ef251 | Pantry and Retrospective |
| 5f4b327b9 | b1e6057ce | executable gate fixtures |
| 27de8d8c2 | 432332c0e | discovery cancellation |
| ab7f57f8e | 59e0bd9f1 | Day claim title limit |
| 52b335180 | f4139f8f2 | private Retrospective publication |
| 380565896 | 8ceb50ecc | neutral input vocabulary |
| 9041cfe6a | c87c078ff | rendered SVG measurement |
| 2befd1fe4 | 559683290 | linked-directory provenance |
| c83d923e6 | ccb686eaf | trusted Day grants |
| 6f1f53a8a | 091f2b649 | serialized claims/accounting |
| df25cf935 | f572d45a0 | Backlog durable work/recovery |
| 32762395f | 98b3d93c3 | PR native work/recovery |
| 5f9007482 | b7b023c9c | ledger route boundary docs |
| b15ff1739 | 57f8df9f4 | offline Prolog |
| 7561f150e | d78c75500 | pure memory projection |
| c71fad865 | a5a616720 | paired workflow authoring |
| be927b16d | 9294bd654 | cleanup/recovery fixtures |
| f637fd8b0 | 8fcfb2d77 | bounded custody decisions |
| a4348fc28 | f7811b0c7 | scoped review dispositions |
| 70de10e80 | eb7df4528 | Start catch-up regression |
| cdfcb74da | b135e38f4 | private runnable lab |
| 7f9cda667 | 94e90e9f3 | portable Bun/check projection |
| 0cd1c9f78 | d6a6ba1f8 | executed recovery evidence |

Raw local command output: `.cache/rules-engine/final-rebase-range-diff.log`. The user's exported transcript remains untracked and untouched. No installed setup, ai-sharing mirror or devbox was changed.
