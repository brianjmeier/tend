
export const shortMachine = (machine: string): string => {
  const at = machine.lastIndexOf("@")
  return at === -1 ? machine : machine.slice(at + 1)
}

const REGION_WORD = /^(?:US|EU|UK|GB|CA|JP|KR|CN|IN|AU|SG|DE|FR|BR|APAC|EMEA|LATAM)$/
const REGION_ID = /^(?:us|eu|ap|ca|sa|me|af|asia|europe|northamerica|southamerica|australia)-?(?:east|west|central|north|south|northeast|northwest|southeast|southwest)\d*(?:-\d+)?$/i
const isRegion = (word: string): boolean => REGION_WORD.test(word) || REGION_ID.test(word)

export const shortModel = (model: string): string => {
  const name = model
    .slice(model.lastIndexOf("/") + 1)
    .replace(/\s*\([^()]*\)\s*$/, "")
    .trim()
  const words = name.split(/\s+/)
  const region = words.findIndex((word, index) => index > 0 && isRegion(word))
  return region === -1 ? name : words.slice(0, region).join(" ")
}
