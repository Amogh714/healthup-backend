const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const validator = require("validator");
const { User } = require("../models/user");
const { HttpError } = require("../utils/errors");
const { validationatsignup } = require("../utils/validation");

const authRouter = express.Router();

const TOKEN_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const cookieOptions = {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: TOKEN_AGE_MS,
};

//never send the hashed password back
const safeUser = (user) => {
    const { password, ...rest } = user.toObject();
    return rest;
};

authRouter.post("/signup",async(req,res)=>{
    //validating function
    validationatsignup(req);
    const {firstName,lastName,emailId,password,age,gender}=req.body;
    //hashing is done here
    const hashedpassword=await bcrypt.hash(password,10)
    const user=new User({
        firstName,
        lastName,
        emailId,
        password:hashedpassword,
        age,
        gender
    });

    try{
        await user.save();
    }catch(err){
        //schema rules that failed (name pattern, age, gender ...)
        if(err.name==="ValidationError"){
            throw new HttpError(400,Object.values(err.errors)[0].message);
        }
        throw err;
    }
    const token=jwt.sign({_id:user._id},process.env.JWT_ACCESS_SECRET,{expiresIn:"7d"});
    res.cookie("token",token,cookieOptions).status(201).send(safeUser(user));
})

authRouter.post("/login", async(req,res)=>{
    const{emailId,password}=req.body;
    if(typeof emailId!=="string"||typeof password!=="string"||!validator.isEmail(emailId)){
        throw new HttpError(401,"invalid credentials");
    }
    const user=await User.findOne({emailId:emailId.trim().toLowerCase()});
    if(!user){
        throw new HttpError(401,"invalid credentials");
    }
    const ispasswordright=await bcrypt.compare(password,user.password);
    if(!ispasswordright){
        throw new HttpError(401,"invalid credentials");
    }
    const token=jwt.sign({_id:user._id},process.env.JWT_ACCESS_SECRET,{expiresIn:"7d"});
    res.cookie("token",token,cookieOptions).send(safeUser(user));
})

authRouter.post("/logout",(req,res)=>{
    const { maxAge, ...clearOptions } = cookieOptions;
    res.clearCookie("token",clearOptions);
    res.send("logout successfull")
})

module.exports = authRouter;
