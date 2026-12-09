
pipeline {
    agent any

    options {
        timestamps()
        timeout(time: 10, unit: 'MINUTES')
        disableConcurrentBuilds()
    }

    stages {
        stage('Checkout Verification') {
            steps {
                echo 'Beacon repository checked out successfully!'
                sh 'pwd'
                sh 'git rev-parse --short HEAD'
                sh 'ls -la'
            }
        }

        stage('Environment Verification') {
            steps {
                sh 'whoami'
                sh 'git --version'
                sh 'docker --version'
            }
        }
    }
}
