export class StationBuilding extends Error {
  constructor(readonly stationId: string) {
    super(`The station "${stationId}" is still building; it takes calls once it is live.`)
    this.name = "StationBuilding"
  }
}
