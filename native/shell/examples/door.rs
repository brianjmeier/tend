use std::{path::PathBuf, process::ExitCode};

use tend_gardens::{
    door::{self, LINE_BOUND, Route},
    place::{Told, door_of, read_place},
};

const USAGE: &str = "usage: door <place file> <folder> call <procedure> <json> | door <place file> <folder> stream data <lines to read, 0 for all>";

async fn ran(args: &[String]) -> Result<(), String> {
    let [place, folder, rest @ ..] = args else {
        return Err(USAGE.to_owned());
    };
    let door = door_of(&read_place(&PathBuf::from(place))?, &Told::Under { folder: PathBuf::from(folder) });
    match rest {
        [verb, name, body] if verb == "call" => {
            let called = door::call(&door, name, body.clone()).await;
            println!("{}", serde_json::to_string(&called).map_err(|error| error.to_string())?);
            Ok(())
        }
        [verb, route, count] if verb == "stream" && route == "data" => {
            let wanted: usize = count.parse().map_err(|_| USAGE.to_owned())?;
            let mut seen = 0_usize;
            let ended = door::stream(&door, Route::Data, LINE_BOUND, std::future::pending::<()>(), |line| {
                seen += 1;
                println!("line {}", line.len());
                wanted == 0 || seen < wanted
            })
            .await;
            println!("ended {}", serde_json::to_string(&ended).map_err(|error| error.to_string())?);
            Ok(())
        }
        _ => Err(USAGE.to_owned()),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let runtime = match tokio::runtime::Builder::new_current_thread().enable_all().build() {
        Ok(runtime) => runtime,
        Err(error) => {
            eprintln!("{error}");
            return ExitCode::FAILURE;
        }
    };
    match runtime.block_on(ran(&args)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("{why}");
            ExitCode::from(2)
        }
    }
}
