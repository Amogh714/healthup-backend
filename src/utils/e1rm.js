const Workout=require("../models/workout");

//best epley 1rm (w*(1+reps/30)) of each workout for one exercise
//used by /workouts/predict and the plateau tool so both give same numbers
//userId must come from the jwt, returns last `limit` sessions oldest first
const bestE1RMBySession=async(userId,name,limit=8)=>{
    return Workout.aggregate([
        {$match:{user:userId,"exercises.name":name}},
        {$unwind:"$exercises"},
        {$match:{"exercises.name":name}},
        {$unwind:"$exercises.sets"},
        {$match:{"exercises.sets.done":true,"exercises.sets.weight":{$gt:0},"exercises.sets.reps":{$gt:0}}},
        {
            $group:{
                _id:"$_id",
                date:{$first:"$startedAt"},
                e1rm:{
                    $max:{
                        $cond:[
                            {$lte:["$exercises.sets.reps",1]},
                            "$exercises.sets.weight",
                            {$multiply:["$exercises.sets.weight",{$add:[1,{$divide:["$exercises.sets.reps",30]}]}]},
                        ],
                    },
                },
            },
        },
        {$sort:{date:-1}},
        {$limit:limit},
        {$sort:{date:1}},
        {$project:{_id:0,date:1,e1rm:1}},
    ]).collation({locale:"en",strength:2}); //bench press = Bench Press
};

module.exports={bestE1RMBySession};
