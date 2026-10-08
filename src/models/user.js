const mongoose = require("mongoose");
const validator=require("validator");
const userSchema= new mongoose.Schema({
    firstName:{
        type:String,
        required:true,
        maxlength:50,
        match:[
            /^[A-Za-z'-]+$/ ,
            "name cannot contain any number"
        ]
    },
    lastName:{
        type:String,
        maxlength:100
    },
    emailId:{
        type:String,
        required:true,
        lowercase:true,
        trim:true,
        unique:true,
        validate(v){
            if(!validator.isEmail(v)){
                throw new Error("invalid email given"+v);
            }
        }
        
    },
    password:{
        type:String,
        required:true,
        minlength:8,
        validate(v){
            if(!validator.isStrongPassword(v)){
                throw new Error("password is not strong "+v)
            }
        }
    },
    age:{
        type:Number,
        min:6
    },
    gender:{
        type:String,
        validate(v){
            if(!["male","female","other","attack helicopter"].includes(v.toLowerCase())){
                throw new Error("invalid gender")
            }
        }
    },
    refreshtoken:{
        type:String
    }
},
{
    timestamps:true
});
const User=mongoose.model("User",userSchema);
module.exports={User};