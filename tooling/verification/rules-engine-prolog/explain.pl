why(snapshot(Checks, Owed, Assigned, Satisfied), Result) :-
  findall(Name, member(check(Name, _, failed, _), Checks), Blockers),
  findall(Id, member(standing(Id, _), Owed), OwedIds),
  findall(Id, member(standing(Id, _), Assigned), AssignedIds),
  findall(Id, member(standing(Id, _), Satisfied), SatisfiedIds),
  Result = _{blockers:Blockers, owed:OwedIds, assigned:AssignedIds, satisfied:SatisfiedIds}.

alternatives(snapshot(Checks, Owed, Assigned, Satisfied), snapshot(AfterChecks, AfterOwed, AfterAssigned, AfterSatisfied), Result) :-
  findall(Name, (member(check(Name, _, failed, _), Checks), member(check(Name, _, passed, _), AfterChecks)), Cleared),
  findall(Name, (member(check(Name, _, passed, _), Checks), member(check(Name, _, failed, _), AfterChecks)), NewBlockers),
  findall(Id, (member(standing(Id, _), AfterOwed), \+ member(standing(Id, _), Owed)), NewlyOwed),
  findall(Id, (member(standing(Id, _), Owed), \+ member(standing(Id, _), AfterOwed)), NoLongerOwed),
  findall(Id, member(standing(Id, _), AfterOwed), OwedNow),
  findall(Id, (member(standing(Id, _), AfterAssigned), \+ member(standing(Id, _), Assigned)), NewlyAssigned),
  findall(Id, (member(standing(Id, _), AfterSatisfied), \+ member(standing(Id, _), Satisfied)), NewlySatisfied),
  Result = _{clearedChecks:Cleared, newBlockers:NewBlockers, newlyOwed:NewlyOwed, noLongerOwed:NoLongerOwed, owedNow:OwedNow, newlyAssigned:NewlyAssigned, newlySatisfied:NewlySatisfied}.
